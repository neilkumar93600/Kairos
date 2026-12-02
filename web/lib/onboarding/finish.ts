import type { FactKind, ImportDetail } from "@auto-career/shared";

/* ===== O6 check what we read ===== */

// Same word list as the parser's redaction guard (server/src/jobs/parse-resume.ts NOT_A_NAME): a first line with one of
// these words is a headline or a section title, not a name.
const NOT_A_NAME = /\b(?:resume|r[eé]sum[eé]|curriculum|vitae|cv|summary|profile|objective|contact|experience|education|skills|engineer|engineering|developer|manager|analyst|scientist|designer|consultant|intern|student|software|data|senior|junior|lead|product|marketing|director|architect|specialist|associate|full|stack|frontend|backend|machine|learning|executive|coordinator|assistant|writer|representative|nurse|teacher|recruiter|officer|administrator|technician|accountant|sales|operations|research|technical)\b/i;

/** A person's name as far as a prefill can tell: has a letter, no digits or @, no headline word. */
export const looksLikeName = (s: string) => {
  const t = s.trim();
  return /\p{L}/u.test(t) && t.length <= 120 && !/[\d@]/.test(t) && !NOT_A_NAME.test(t);
};

/** O6 name field: the account name (Google), else the import's contact name; empty rather than a headline. */
export const prefillName = (account: string, fromImport: string | null): string =>
  [account, fromImport ?? ""].map((n) => n.trim()).find((n) => n && looksLikeName(n)) ?? "";

export interface CheckDeps {
  updateName: (name: string) => Promise<void>;
  confirm: (ids: string[]) => Promise<void>;
  createBase: () => Promise<void>;
}

export interface CheckInput {
  name: string;
  /** user.name as stored; the name is written only when it differs. */
  savedName: string;
  /** The unconfirmed fact ids rendered when the button was pressed (AC-O6-2). */
  ids: string[];
  confirmedAny: boolean;
  base: "create" | "reuse";
}

export class CheckRefusal extends Error {}

/**
 * Every O6 write goes through here. "later" writes nothing. "all" (Everything here is right): name, then confirm the ids
 * on screen. "continue": a changed name, then the base resume; it never confirms, and needs a fact confirmed first.
 */
export async function runCheck(action: "later" | "all" | "continue", input: CheckInput, deps: CheckDeps) {
  if (action === "later") return;
  const name = input.name.trim();
  // What the user typed is theirs: only a blank (or invisible) name is refused, never a headline-looking one.
  if (!/\p{L}/u.test(name)) throw new CheckRefusal("Enter your full name.");
  if (action === "continue" && !input.confirmedAny) throw new CheckRefusal("Confirm at least one fact, or choose Check later.");
  if (name !== input.savedName.trim()) await deps.updateName(name);
  if (action === "all") {
    if (input.ids.length) await deps.confirm(input.ids);
    return;
  }
  if (input.base === "create") await deps.createBase();
}

type Fact = { id: string; kind: FactKind };
const KIND_GROUPS: Array<[string, FactKind[]]> = [
  ["Jobs", ["role", "metric"]],
  ["Education", ["education", "certification"]],
  ["Skills", ["skill"]],
  ["Projects", ["project"]],
];

/**
 * Facts by job when the import says which job each came from (its employments, in resume order), the rest by kind
 * (copy O6.group.*). After a reload the import is gone, so everything groups by kind.
 */
export function groupFacts<F extends Fact>(facts: F[], from?: Pick<ImportDetail, "employments"> & { facts: Array<{ id: string; employmentId: string | null }> }) {
  const jobOf = new Map((from?.facts ?? []).map((f) => [f.id, f.employmentId]));
  const groups = (from?.employments ?? []).map((e) => ({
    key: e.id,
    title: `${e.title}, ${e.company}`,
    facts: facts.filter((f) => jobOf.get(f.id) === e.id),
  }));
  const placed = new Set(groups.flatMap((g) => g.facts.map((f) => f.id)));
  const rest = facts.filter((f) => !placed.has(f.id));
  groups.push(...KIND_GROUPS.map(([title, kinds]) => ({ key: title, title, facts: rest.filter((f) => kinds.includes(f.kind)) })));
  return groups.filter((g) => g.facts.length);
}

/* ===== O7 done ===== */

/** Match cards shown on O7. */
export const SHOWN = 3;
/** O7 re-reads /matches this often, this many times (about five minutes), then says no match yet. */
export const POLL_EVERY_MS = 15_000;
export const POLL_BUDGET = 20;

/** Only scored `new` rows; the server sends no others today, this keeps it so (AC-O7-1). */
export const shownMatches = <M extends { status: string; score: number | null }>(rows: M[]) =>
  rows.filter((r) => r.status === "new" && r.score !== null).slice(0, SHOWN);

export type DoneState = "unconfirmed" | "nocredits" | "found" | "scoring" | "none";

export function doneState(d: { confirmedAny: boolean; available: number; found: number; polling: boolean }): DoneState {
  if (d.found > 0) return "found";
  if (!d.confirmedAny) return "unconfirmed";
  // score-matches.ts skips a user with nothing available, so there is nothing to wait for.
  if (d.available <= 0) return "nocredits";
  return d.polling ? "scoring" : "none";
}

/**
 * Calls refresh every POLL_EVERY_MS, POLL_BUDGET times, then onEnd once. Returns stop: O7 calls it on unmount and when a
 * match shows (the state leaves "scoring", which ends the effect).
 */
export function pollMatches(refresh: () => void, onEnd: () => void): () => void {
  let n = 0;
  const timer = setInterval(() => {
    refresh();
    if (++n >= POLL_BUDGET) {
      clearInterval(timer);
      onEnd();
    }
  }, POLL_EVERY_MS);
  return () => clearInterval(timer);
}
