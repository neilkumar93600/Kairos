import { Router } from "express";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { z } from "zod";
import {
  resumeInputSchema,
  suggestionRequestSchema,
  type Resume,
  type ResumeInput,
  type FactKind,
  type SuggestionRequest,
} from "@auto-career/shared";
import { db } from "../db/client";
import { applications, companies, facts, jobs, matches } from "../db/schema";
import type { SessionUser } from "../lib/auth";
import { asActor } from "../lib/actor";
import { HttpError, notFound } from "../lib/errors";
import { aiLimiter } from "../middleware/rate-limit";
import { currentUser } from "../middleware/require-auth";
import { validateBody } from "../middleware/validate";
import type { ProfileFact } from "../services/resume-doc";
import { defaultBase, saveDocument, snapshotBeforeAi, toDetail } from "../services/resume-library";
import { freeQuestion, suggestEdits } from "../services/resume-writer";
import { metered } from "../services/allowance";
import { planFor } from "../services/submissions";
import { gatewayCtx } from "../llm/wire";

/** The structured base resume and the Resume Writer (spec 2026-10-23-resume-workspace, section 6). Mounted at /api/resume. */
export const resumeRouter = Router();

/** Each call is a Sonnet request: 10 a minute per user, counted in Postgres so replicas share it (middleware/rate-limit.ts). */
export const writerLimiter = aiLimiter("ai_burst");

const FACT_COLUMNS = { id: facts.id, kind: facts.kind, text: facts.text, sourceSpan: facts.sourceSpan, confirmed: facts.confirmed };

export const userFacts = (userId: string): Promise<ProfileFact[]> =>
  db().select(FACT_COLUMNS).from(facts).where(eq(facts.userId, userId)).orderBy(facts.createdAt);

/**
 * The default base resume of the user's default profile, which the legacy /resume routes alias (05-api 11.1 as amended
 * by WP-43). Built from confirmed facts on first use (services/resume-library.ts).
 */
export async function loadResume(user: SessionUser, _factRows?: ProfileFact[]): Promise<Resume> {
  return toDetail(await defaultBase(user.id, await planFor(db(), user.id)));
}

/**
 * A job the user can see: one of their matches or applications. Anything else is a 404. With `forModel` (a route that
 * sends the posting to a model: tailoring, suggestions for a job) a match counts only while it is in the fit-gated feed
 * (status new or queued) or when the user pasted its link themselves (source manual_url, the import's "Tailor anyway"):
 * an allowlist, so below_bar, and a below_bar row that later became skipped or expired, never count (INV-1, T-017.3
 * appsec M1). Any application of the user's for the job still counts: the queue route refuses pipeline below_bar and
 * expired matches, so one exists only for a job that passed the gate or for that same manual choice.
 */
export async function visibleJob(userId: string, jobId: string, { forModel = false }: { forModel?: boolean } = {}) {
  if (!z.uuid().safeParse(jobId).success) throw notFound("Job");
  const [job] = await db()
    .select({ title: jobs.title, company: companies.name, descriptionText: jobs.descriptionText })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .leftJoin(matches, and(eq(matches.jobId, jobs.id), eq(matches.userId, userId)))
    .leftJoin(applications, and(eq(applications.jobId, jobs.id), eq(applications.userId, userId)))
    .where(
      and(
        eq(jobs.id, jobId),
        or(
          isNotNull(applications.id),
          forModel ? and(isNotNull(matches.id), or(eq(matches.source, "manual_url"), inArray(matches.status, ["new", "queued"]))) : isNotNull(matches.id),
        ),
      ),
    )
    .limit(1);
  if (!job) throw notFound("Job");
  return job;
}

resumeRouter.get("/", async (req, res) => {
  res.json({ resume: await loadResume(currentUser(req)) });
});

/** Saves the default base resume: the truth lock, a revision of the old document, the write (resume-library saveDocument). */
resumeRouter.put("/", validateBody(resumeInputSchema), async (req, res) => {
  const me = currentUser(req);
  const base = await defaultBase(me.id, await planFor(db(), me.id));
  res.json({ resume: await toDetail(await saveDocument(me.id, base.id, req.body as ResumeInput)) });
});

/** The user's own note, unconfirmed: their words (asserted_by 'user'), so it is written as the user. */
export const noteFact = (userId: string) => async ({ kind, text }: { kind: FactKind; text: string }): Promise<ProfileFact> => {
  const [fact] = await db().transaction(async (tx) => {
    await asActor(tx, "user");
    return tx.insert(facts).values({ userId, kind, text, confirmed: false, assertedBy: "user" }).returning(FACT_COLUMNS);
  });
  if (!fact) throw new Error("Fact insert returned no row");
  return fact;
};

/** Resume Writer proposals for one scope. Nothing is saved except a `note`, which becomes an unconfirmed fact. */
resumeRouter.post("/suggestions", writerLimiter, validateBody(suggestionRequestSchema), async (req, res) => {
  const me = currentUser(req);
  const body = req.body as SuggestionRequest;
  const [factRows, job, plan] = await Promise.all([userFacts(me.id), body.jobId ? visibleJob(me.id, body.jobId, { forModel: true }) : null, planFor(db(), me.id)]);
  const resume = await loadResume(me, factRows);
  const ctx = { resume, facts: factRows, job };
  const deps = {
    createFact: noteFact(me.id),
    beforeModel: () => snapshotBeforeAi(me.id, resume.id),
    callCtx: gatewayCtx({ userId: me.id, plan, ...(body.jobId ? { jobId: body.jobId } : {}), feature: "resumeSuggestions", signal: res.locals.deadline }),
  };
  // A question that needs no model costs no unit, and still reaches a user at the daily limit.
  const free = await freeQuestion(body, ctx, deps);
  if (free) {
    res.json(free);
    return;
  }
  // F11: 1 unit, 4 for the whole-resume scope (05-api 11.5).
  const allowance = { userId: me.id, plan, feature: "resumeSuggestions" as const, units: body.scope === "resume" ? 4 : 1 };
  const result = await metered(res, allowance, () => suggestEdits(body, ctx, deps));
  res.json(result);
});
