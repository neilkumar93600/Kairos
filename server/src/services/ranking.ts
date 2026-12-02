import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { Preferences } from "@auto-career/shared";
import { db } from "../db/client";
import { applications, facts, jobs, profiles, userJobRanks } from "../db/schema";
import { passesHardFilters } from "./fit";
import { computeJobFit, prepareFacts, type PreparedFacts } from "./job-fit";
import { jobsForUser, toUserPrefilter, type JobCandidate } from "./prefilter";

/**
 * Ranks every open job a user could want, cheaply and best-first (T-017.2, 04-matching 5.4 and 7.4, adr-002-ranked-browse.md):
 * the newest RANK_MAX_READ postings of the window that the prefilter keeps, the hard filters, then F1 on confirmed facts
 * only. The order is the evidence the facts give (requirement points plus keyword points, unscaled, so a posting that can
 * only be judged on its title does not top the list), then F1, then the newest, then the id. The best RANK_KEEP go to
 * user_job_ranks in one upsert. No model call; jobs/score-matches.ts spends the model's scores from the top of this list.
 */

/**
 * The visible window and the most postings one rank reads. ponytail: the newest 5,000; the full-text recall stage of
 * 04-matching 5.4 comes at about 20k open jobs. A full rank is about 2.5 s of CPU, one at a time per worker: at 10k users
 * the nightly pass takes hours, so raise rank-user's QUEUE_CONCURRENCY or add replicas before then.
 */
export const RANK_WINDOW_DAYS = 30;
export const RANK_MAX_READ = 5000;
/** Rows kept per user: user_job_ranks_arrays_ck holds the same bound. */
export const RANK_KEEP = 1000;
/** Postings between yields, so one rank never holds the worker's event loop (BullMQ lock renewals, other queues). */
const YIELD_EVERY = 250;

export type ConfirmedFact = { id: string; kind: string; text: string; confirmed: boolean };

const CONFIRMED_FACT = { id: facts.id, kind: facts.kind, text: facts.text, confirmed: facts.confirmed };
/** A user's confirmed facts in a stable order: the same 80 each run, so the summary, the score and the F1 floor do not move. */
export const confirmedFacts = (userId: string): Promise<ConfirmedFact[]> =>
  db().select(CONFIRMED_FACT).from(facts).where(and(eq(facts.userId, userId), eq(facts.confirmed, true))).orderBy(asc(facts.createdAt), asc(facts.id)).limit(80);

/** What each company counts toward the per-company limit for this user: the number passesHardFilters takes. */
export async function companyCounts(userId: string): Promise<Map<string, number>> {
  const rows = await db()
    .select({ companyId: jobs.companyId, n: sql<number>`count(*)::int` })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(and(eq(applications.userId, userId), gte(applications.createdAt, sql`now() - interval '30 days'`)))
    .groupBy(jobs.companyId);
  return new Map(rows.map((r) => [r.companyId, r.n]));
}

const fitInput = (job: { id: string; title: string; companyName: string; descriptionText: string }, rows: ConfirmedFact[], prefs: Preferences) => ({
  job,
  facts: rows,
  resumeText: "",
  preferences: { roles: prefs.roles, seniority: prefs.seniority },
});

/**
 * F1 in pre-rank mode (04-matching 7.1): no resume text, so a confirmed fact's keyword counts. The F1 floor is taken on this.
 * `prepared` must come from the same `rows` (prepareFacts); it saves the per-fact work when many postings are scored.
 */
export function prerankScore(job: { id: string; title: string; companyName: string; descriptionText: string }, rows: ConfirmedFact[], prefs: Preferences, prepared?: PreparedFacts): number {
  return computeJobFit(fitInput(job, rows, prefs), prepared).score;
}

export interface RankedJob {
  id: string;
  /** Pre-rank F1, 0-100. */
  f1: number;
  /** Evidence items (the posting's requirements in the scored pool and its known skills) covered by confirmed facts, of total. */
  covered: number;
  total: number;
}

/**
 * The pure step: gate, F1, order, cut. Yields to the event loop every YIELD_EVERY postings. `found` is newest first, as
 * jobsForUser reads it; the visible_at tie-break does not rely on that.
 */
export async function rankJobs(found: JobCandidate[], rows: ConfirmedFact[], prefs: Preferences, counts: ReadonlyMap<string, number>): Promise<{ jobs: RankedJob[]; passing: number }> {
  const prepared = prepareFacts(rows);
  const scored: (RankedJob & { evidence: number; visibleAt: number })[] = [];
  for (const [i, job] of found.entries()) {
    if (i > 0 && i % YIELD_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
    if (!passesHardFilters(job, prefs, counts.get(job.companyId) ?? 0).pass) continue;
    const fit = computeJobFit(fitInput(job, rows, prefs), prepared);
    const required = fit.requirements.filter((r) => r.required);
    const pool = required.length ? required : fit.requirements;
    scored.push({
      id: job.id,
      f1: fit.score,
      // Requirements Coverage and Keyword Match as earned, out of 70: a category that could not be judged adds nothing.
      evidence: (fit.categories?.[0]?.points ?? 0) + (fit.categories?.[1]?.points ?? 0),
      covered: pool.filter((r) => r.status === "covered").length + fit.keywords.filter((k) => k.status !== "no_fact").length,
      total: pool.length + fit.keywords.length,
      visibleAt: job.visibleAt,
    });
  }
  scored.sort((a, b) => b.evidence - a.evidence || b.f1 - a.f1 || b.visibleAt - a.visibleAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { jobs: scored.slice(0, RANK_KEEP).map(({ id, f1, covered, total }) => ({ id, f1, covered, total })), passing: scored.length };
}

/** Ranks one user's jobs and stores the list (one upsert). Null when the user has no preferences yet. */
export async function rankUser(userId: string): Promise<{ ranked: number; passing: number; factsCount: number } | null> {
  const [profile] = await db().select({ preferences: profiles.preferences }).from(profiles).where(eq(profiles.userId, userId));
  const prefs = profile?.preferences;
  if (!prefs) return null;
  const [rows, counts] = await Promise.all([confirmedFacts(userId), companyCounts(userId)]);
  const found = await jobsForUser(db(), userId, toUserPrefilter(prefs, counts), { visibleDays: RANK_WINDOW_DAYS, limit: RANK_MAX_READ, ranked: true });
  const { jobs: ranked, passing } = await rankJobs(found, rows, prefs, counts);
  const values = {
    jobIds: ranked.map((j) => j.id),
    f1: ranked.map((j) => j.f1),
    covered: ranked.map((j) => j.covered),
    total: ranked.map((j) => j.total),
    passing,
    factsCount: rows.length,
    rankedAt: new Date(),
  };
  await db().insert(userJobRanks).values({ userId, ...values }).onConflictDoUpdate({ target: userJobRanks.userId, set: values });
  return { ranked: ranked.length, passing, factsCount: rows.length };
}
