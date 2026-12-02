import type { Job } from "bullmq";
import { and, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { db } from "../db/client";
import { facts, profiles, resumeImports, user } from "../db/schema";
import { decrypt } from "../lib/crypto";
import { logger } from "../lib/logger";
import { finalizeFacts, normalizeForHash } from "../services/import/finalize";
import { sourceAad } from "../services/import/imports";
import { contactIn } from "../services/import/source";
import { EMAIL, phonesIn } from "../llm/redact";
import { parseResumeToFacts, parserInput } from "../services/resume-parser";
import { planFor } from "../services/submissions";
import { isKillSwitch } from "../llm/errors";
import { gatewayCtx } from "../llm/wire";
import type { JobData } from "./queues";

// ponytail: heuristic, ceiling: contactIn only sees a plain 2-4 word first line, so RESUME headers, "Name | Title", "Name, PhD",
// 5-word names and lowercase names are missed (nothing redacted, the unchanged behaviour); no header-block parser until needed.
// contactIn takes any 2-4 capitalised-word first line as a name; a line holding a heading or job word
// is not trusted. A real name containing one of these words is not redacted, which is the unchanged (pre-fix) behaviour.
const NOT_A_NAME = /\b(?:resume|r[eé]sum[eé]|curriculum|vitae|cv|summary|profile|objective|contact|experience|education|skills|engineer|engineering|developer|manager|analyst|scientist|designer|consultant|intern|student|software|data|senior|junior|lead|product|marketing|director|architect|specialist|associate|full|stack|frontend|backend|machine|learning|executive|coordinator|assistant|writer|representative|nurse|teacher|recruiter|officer|administrator|technician|accountant|sales|operations|research|technical)\b/i;
const nameIn = (source: string) => {
  const n = contactIn(source)?.name;
  return n && !NOT_A_NAME.test(n) ? n : "";
};

const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWord = (v: string) => new RegExp(`(?<!\\w)${esc(v)}(?!\\w)`, "gi");

/**
 * Header block, for a blank profile name (INV-15). In the first 5 non-empty lines, every line up to the first one with
 * an email or phone is the candidate's header. Each segment (split on | bullet dash comma) without a heading or job
 * word becomes "[candidate]", so "Name | Title" keeps the title; on the contact line only name-like segments (2-5
 * words, no digits) go. A multi-word segment is also removed wherever else it appears. No contact line in the first
 * 5 lines: the text is left alone.
 * ponytail: heuristic. A name outside the header block, or on a line with a job word and no separator, stays; a real
 * header parser can replace this.
 */
function headerBlock(source: string): { text: string; names: string[] } {
  const lines = source.split("\n");
  const idx: number[] = [];
  for (let i = 0; i < lines.length && idx.length < 5; i++) if (lines[i]?.trim()) idx.push(i);
  const hasContact = (l: string) => new RegExp(EMAIL.source, "i").test(l) || phonesIn(l).length > 0;
  const at = idx.findIndex((i) => hasContact(lines[i] ?? ""));
  if (at < 0) return { text: source, names: [] };
  const names: string[] = [];
  idx.slice(0, at + 1).forEach((i, n) => {
    lines[i] = (lines[i] ?? "")
      // 2+ spaces or a tab separate segments too: PDF text often puts "Name  email  phone" on one line (appsec R1c).
      .split(/(\s*[|•·–—,]\s*|\s{2,}|\t)/)
      .map((seg, k) => {
        const words = seg.trim().split(/\s+/).length;
        if (k % 2 || !seg.trim() || NOT_A_NAME.test(seg)) return seg;
        if (n === at && (/[\d@/]/.test(seg) || words < 2 || words > 5)) return seg;
        // Only the first name-like segment is the name and goes text-wide; later ones ("San Francisco, CA") stay header-only.
        if (!names.length && words >= 2 && words <= 5 && !/\d/.test(seg)) names.push(seg.trim());
        return "[candidate]";
      })
      .join("");
  });
  return { text: lines.join("\n"), names };
}

/**
 * The contact the parser input is redacted with. A code-only sign-up leaves user.name blank, so the name falls back to
 * the one found in the resume text (deterministic, for redaction only: never stored, no model call; INV-14/15).
 */
export function redactionInput(
  who: { name?: string | null; email?: string | null; phone?: string | null; linkedinUrl?: string | null; githubUrl?: string | null; portfolioUrl?: string | null } | undefined,
  source: string,
) {
  const profileName = who?.name?.trim() ?? "";
  const guess = nameIn(source);
  const header = profileName ? { text: source, names: [] as string[] } : headerBlock(source);
  // redactResumeHeader takes one name. When the profile's and the resume's differ (a prefilled "Pri R" against "Priya
  // Raman"), the resume's goes here first; parserInput and the containment check both run on the returned text.
  let text = header.text;
  for (const n of header.names) text = text.replace(wholeWord(n), "[candidate]");
  if (guess && profileName && guess.toLowerCase() !== profileName.toLowerCase()) text = text.replace(wholeWord(guess), "[contact]");
  const contact = {
    name: profileName || guess,
    email: who?.email ?? "",
    phone: who?.phone ?? undefined,
    links: [who?.linkedinUrl, who?.githubUrl, who?.portfolioUrl].filter((l): l is string => Boolean(l)),
  };
  return { contact, source: text };
}

/** A job's attempts before the import is marked failed (the stuck-parse reconciler uses the same ceiling). */
export const MAX_PARSE_ATTEMPTS = 3;

/**
 * Turns one import into unconfirmed facts (PRD 6.4, D8; agent spec 01-resume-parser 7.4 as amended by WP-49). Claims
 * the import, decrypts its source, runs resume-parser on the redacted text, applies the deterministic checks, then in
 * one transaction replaces only THIS import's unconfirmed imported facts: confirmed facts, user-written facts and other
 * imports' facts are never touched, and a fact the bank already holds is listed as a duplicate instead of inserted.
 */
export async function processParseResume(job: Job<JobData["parse-resume"]>) {
  // Queued before WP-17 by resume profile: backfill-sources moves that source to an import, which the reconciler parses.
  if (!("importId" in job.data)) return { skipped: "legacy" };
  const importId = job.data.importId;
  const started = Date.now();
  const [claimed] = await db()
    .update(resumeImports)
    .set({ parseStatus: "parsing", parseAttempts: sql`${resumeImports.parseAttempts} + 1`, updatedAt: new Date() })
    .where(and(eq(resumeImports.id, importId), inArray(resumeImports.parseStatus, ["pending", "parsing"]), lt(resumeImports.parseAttempts, MAX_PARSE_ATTEMPTS)))
    .returning();
  if (!claimed) return { skipped: "not_pending" };

  try {
    const [who] = await db()
      .select({ name: user.name, email: user.email, phone: profiles.phone, linkedinUrl: profiles.linkedinUrl, githubUrl: profiles.githubUrl, portfolioUrl: profiles.portfolioUrl })
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(eq(user.id, claimed.userId));
    const decrypted = decrypt(claimed.sourceTextEnc, sourceAad(claimed.id)).toString("utf8");
    const { contact, source } = redactionInput(who, decrypted);
    const ctx = gatewayCtx({ userId: claimed.userId, plan: await planFor(db(), claimed.userId) });
    const parsed = await parseResumeToFacts(source, contact, ctx);
    // The containment check reads exactly what the model was given (parserInput), no more.
    const { kept, counts } = finalizeFacts(parsed, parserInput(source, contact));

    const added = await db().transaction(async (tx) => {
      await tx
        .delete(facts)
        .where(and(eq(facts.importId, claimed.id), eq(facts.confirmed, false), eq(facts.assertedBy, "import")));
      const bank = await tx.select({ id: facts.id, kind: facts.kind, text: facts.text }).from(facts).where(eq(facts.resumeProfileId, claimed.resumeProfileId));
      const known = new Map(bank.map((f) => [`${f.kind}|${normalizeForHash(f.text)}`, f.id]));
      const duplicates = new Set<string>();
      const fresh = kept.filter((f) => {
        const id = known.get(`${f.kind}|${normalizeForHash(f.text)}`);
        if (id) duplicates.add(id);
        return !id;
      });
      if (fresh.length) {
        // Facts list by created_at, then id: one transaction's now() would leave file order to random ids.
        const at = Date.now();
        await tx
          .insert(facts)
          .values(fresh.map((f, i) => ({ ...f, userId: claimed.userId, resumeProfileId: claimed.resumeProfileId, importId: claimed.id, confirmed: false, assertedBy: "import" as const, createdAt: new Date(at + i) })))
          .onConflictDoNothing({ target: [facts.resumeProfileId, facts.sourceSpanHash] });
      }
      await tx
        .update(resumeImports)
        .set({ parseStatus: "parsed", parseError: null, parserVersion: 1, parsedAt: new Date(), duplicateFactIds: [...duplicates].slice(0, 200), updatedAt: new Date() })
        .where(eq(resumeImports.id, claimed.id));
      // Forward only (resume-64): a user past this step who imports again is never sent back to confirm-facts.
      await tx
        .update(profiles)
        .set({ onboardingStep: "confirm-facts", updatedAt: new Date() })
        .where(and(eq(profiles.userId, claimed.userId), inArray(profiles.onboardingStep, ["goals", "target", "resume"])));
      return { facts: fresh.length, duplicates: duplicates.size };
    });
    // Parse metrics (resume-68): counts only, never text.
    logger.info({ metric: "resume_parse", outcome: "parsed", importId, sourceKind: claimed.sourceKind, ms: Date.now() - started, ...added, ...counts }, "resume parsed");
    return added;
  } catch (err) {
    // A pause outlasts BullMQ's retries, and must not cost the user their import: the attempt is given back and the row
    // waits as pending. The stuck-parse reconciler tries it again every 10 minutes until the switch is lifted.
    if (isKillSwitch(err)) {
      await db()
        .update(resumeImports)
        .set({ parseStatus: "pending", parseAttempts: claimed.parseAttempts - 1, updatedAt: new Date() })
        .where(and(eq(resumeImports.id, importId), ne(resumeImports.parseStatus, "parsed")));
      logger.info({ metric: "resume_parse", outcome: "deferred", importId }, "resume parse held by a kill switch");
      return { deferred: true };
    }
    const last = claimed.parseAttempts >= MAX_PARSE_ATTEMPTS;
    await db()
      .update(resumeImports)
      .set(last ? { parseStatus: "failed", parseError: "attempts_exceeded", updatedAt: new Date() } : { parseStatus: "pending", updatedAt: new Date() })
      .where(and(eq(resumeImports.id, importId), ne(resumeImports.parseStatus, "parsed")));
    logger.warn({ metric: "resume_parse", outcome: last ? "failed" : "retry", importId, attempt: claimed.parseAttempts, ms: Date.now() - started }, "resume parse failed");
    throw err;
  }
}

