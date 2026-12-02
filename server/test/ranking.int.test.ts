import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Preferences } from "@auto-career/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/client";
import { memoryLane } from "./helpers/lanes";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * The ranked pick (T-017.2): services/ranking.ts ranks every open job a user could want, and jobs/score-matches.ts spends
 * the day's scores from the top of that list: on preference save and first facts (backfill), and from the 00:10 UTC tick
 * (rebalance). Under RANKED_PICK a new posting fans out to Pro and Max only; a follow-up always reaches its users.
 */

process.env.DATABASE_URL = testDbUrl("ranking");
// Caps of 10 for every plan (MATCHING_DAILY_CAP_MAX, the WP-23 ceiling), so half a cap is 5 postings, not 70.
process.env.MATCHING_DAILY_CAP_MAX = "10";
process.env.RANKED_PICK = "1";

const scoreFit = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ score: 90, reasons: ["Strong match"] })));
vi.mock("../src/services/fit", async (orig) => ({ ...(await orig<typeof import("../src/services/fit")>()), scoreFit }));
const enqueue = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock("../src/jobs/queues", async (orig) => ({ ...(await orig<typeof import("../src/jobs/queues")>()), enqueue }));

const PREFS: Preferences = {
  roles: ["software engineer"],
  seniority: ["entry"],
  locations: ["New York"],
  remoteOk: true,
  workAuthorization: "citizen_or_pr",
  salaryFloorUsd: null,
  excludedCompanies: [],
  excludedKeywords: [],
  fitThreshold: 75,
  maxApplicationsPerCompanyPer30Days: 5,
};
const CAP = 10;
/** F1 100 for a TypeScript fact: a known skill the fact covers, the title and the seniority. */
const NEAR = "Build APIs in TypeScript.";
/** F1 30: nothing a TypeScript fact covers, only title and seniority. Under the floor of 35 for a full profile. */
const FAR = "Requirements:\n- Kubernetes operators in production\n- Terraform at scale";

describe.skipIf(!hasTestDb)("the ranked pick against Postgres", () => {
  let db: Db;
  let schema: typeof import("../src/db/schema");
  let platform: typeof import("../src/db/schema/platform");
  let scoring: typeof import("../src/jobs/score-matches");
  let ranking: typeof import("../src/services/ranking");
  let lane: ReturnType<typeof memoryLane>;

  beforeAll(async () => {
    db = await testDb("ranking");
    schema = await import("../src/db/schema");
    platform = await import("../src/db/schema/platform");
    scoring = await import("../src/jobs/score-matches");
    ranking = await import("../src/services/ranking");
  });
  beforeEach(async () => {
    scoreFit.mockClear();
    enqueue.mockClear();
    lane = memoryLane();
    scoring.setScoreLane(lane);
    await resetDb(db);
  });
  afterAll(async () => {
    const { closeDb } = await import("../src/db/client");
    await closeDb();
    await closeTestDbs();
  });

  const drain = async () => {
    const runs = await lane.drain((userId) => scoring.processScoreUser({ data: { userId } } as Parameters<typeof scoring.processScoreUser>[0]));
    return runs.reduce((n, r) => n + r.stored + ("belowBar" in r ? r.belowBar : 0), 0);
  };
  const fanOut = async (jobId: string, extra: { userIds?: string[]; attempt?: number } = {}) => {
    await scoring.processScoreMatches({ data: { jobId, ...extra } } as Parameters<typeof scoring.processScoreMatches>[0]);
    return drain();
  };
  const rank = (userId: string, pick: "backfill" | "rebalance") => scoring.processRankUser({ data: { userId, pick } });
  const scoredUsers = () => scoreFit.mock.calls.map((c) => String(c[1]).match(/user ([0-9a-f-]{36})/)?.[1] ?? null);
  const scoredToday = async (userId: string) =>
    (await db.select().from(platform.userDailyUsage).where(eq(platform.userDailyUsage.userId, userId)))[0]?.scored ?? 0;
  const ranksOf = async (userId: string) => (await db.select().from(schema.userJobRanks).where(eq(schema.userJobRanks.userId, userId)))[0];

  /** An eligible user: preferences, `facts` confirmed facts (8 is a full profile: floor 35), credits, a session today. */
  async function candidate(opts: { plan?: "free" | "starter" | "pro" | "max"; facts?: number; session?: boolean } = {}) {
    const id = await seedUser(db, { credits: 5 });
    await db.insert(schema.profiles).values({ userId: id, forwardingAddress: `${id}@inbound.test`, preferences: PREFS });
    await db.insert(schema.facts).values(Array.from({ length: opts.facts ?? 8 }, (_, n) => ({ userId: id, kind: "skill" as const, text: `TypeScript APIs ${n}, user ${id}`, confirmed: true })));
    if (opts.session !== false) await db.insert(schema.session).values({ id: randomUUID(), token: randomUUID(), userId: id, expiresAt: new Date(Date.now() + 86_400_000) });
    if (opts.plan && opts.plan !== "free") await db.update(schema.subscriptions).set({ plan: opts.plan, status: "active" }).where(eq(schema.subscriptions.userId, id));
    return id;
  }

  async function company(active = true) {
    const [c] = await db.insert(schema.companies).values({ name: `Acme ${randomUUID().slice(0, 6)}`, ats: "greenhouse", boardToken: randomUUID(), active }).returning();
    return c!.id;
  }
  async function job(companyId: string, descriptionText = NEAR, minutesAgo = 0) {
    const [j] = await db
      .insert(schema.jobs)
      .values({
        companyId,
        externalId: randomUUID(),
        title: "Software Engineer, New Grad",
        location: "New York, NY",
        descriptionText,
        applyUrl: "https://job-boards.greenhouse.io/x/jobs/1",
        visibleAt: new Date(Date.now() - minutesAgo * 60_000),
      })
      .returning();
    return j!.id;
  }

  it("a new Free user gets pairs queued and scored the same day, best first, none under the floor", async () => {
    const id = await candidate();
    const c = await company();
    const near = [await job(c, NEAR, 3), await job(c, NEAR, 2), await job(c, NEAR, 1)];
    const far = await job(c, FAR);

    // Preference save (routes/profile.ts) queues a backfill; under RANKED_PICK it hands the user to the rank queue.
    const out = await scoring.processScoreMatches({ id: "backfill-u-prefs-1", data: { backfillUserId: id } } as Parameters<typeof scoring.processScoreMatches>[0]);
    expect(out).toEqual({ queued: 0, ranking: true });
    expect(enqueue).toHaveBeenCalledWith("rank-user", { userId: id, pick: "backfill" }, "rank-backfill-u-prefs-1");

    expect(await rank(id, "backfill")).toEqual({ ranked: 4, queued: 3 });
    const ranks = await ranksOf(id);
    // Evidence first (the far job covers nothing), then the newest.
    expect(ranks).toMatchObject({ jobIds: [near[2], near[1], near[0], far], passing: 4, factsCount: 8 });
    expect(ranks!.f1).toHaveLength(4);
    expect(ranks!.f1[3]).toBeLessThan(scoring.F1_FLOOR);
    expect(ranks!.covered.length).toBe(4);
    expect(ranks!.total.length).toBe(4);

    // Every picked pair passes scoreChunk's floor: one model call per pair queued.
    expect(await drain()).toBe(3);
    expect(scoreFit).toHaveBeenCalledTimes(3);
    expect(await scoredToday(id)).toBe(3);
    const rows = await db.select().from(schema.matches).where(eq(schema.matches.userId, id));
    expect(rows.map((m) => m.jobId).sort()).toEqual([...near].sort());
    expect(rows.every((m) => m.selection === "backfill")).toBe(true);
  });

  it("ranks new and below_bar matches and an unscored import, drops decided ones, and picks only what is unscored", async () => {
    const id = await candidate();
    const c = await company();
    const [scored, below, queued, skipped, fresh] = [await job(c), await job(c), await job(c), await job(c), await job(c)];
    const imported = await job(await company(false)); // an imported board: not active
    await db.insert(schema.matches).values([
      { userId: id, jobId: scored, passedFilters: true, score: 90, status: "new" },
      { userId: id, jobId: below, passedFilters: true, score: 50, status: "below_bar" },
      { userId: id, jobId: queued, passedFilters: true, score: 90, status: "queued" },
      { userId: id, jobId: skipped, passedFilters: true, score: 90, status: "skipped" },
      { userId: id, jobId: imported, passedFilters: true, status: "new", source: "manual_url", selection: "import" },
    ]);

    expect(await rank(id, "backfill")).toMatchObject({ queued: 2 });
    expect([...(await ranksOf(id))!.jobIds].sort()).toEqual([scored, below, fresh, imported].sort());
    expect(await drain()).toBe(2);
    // The import is filled in place and stays an import.
    expect((await db.select().from(schema.matches).where(and(eq(schema.matches.userId, id), eq(schema.matches.jobId, imported))))[0]).toMatchObject({
      score: 90,
      source: "manual_url",
      selection: "import",
    });
    expect((await db.select().from(schema.matches).where(and(eq(schema.matches.userId, id), eq(schema.matches.jobId, fresh))))[0]).toMatchObject({ selection: "backfill" });
  });

  it("a new posting fans out to Pro and Max only; a follow-up still reaches the Free user it names", async () => {
    const free = await candidate();
    const starter = await candidate({ plan: "starter" });
    const pro = await candidate({ plan: "pro" });
    const max = await candidate({ plan: "max" });
    const jobId = await job(await company());
    expect(await fanOut(jobId)).toBe(2);
    expect(scoredUsers().sort()).toEqual([pro, max].sort());

    scoreFit.mockClear();
    expect(await fanOut(jobId, { userIds: [free], attempt: 1 })).toBe(1);
    expect(scoredUsers()).toEqual([free]);
    expect(starter).toBeTruthy();
  });

  it("the daily pick of a Pro user takes at most half the cap, leaving the rest for the day's postings; Free takes all of it", async () => {
    const pro = await candidate({ plan: "pro" });
    const free = await candidate();
    const c = await company();
    for (let n = 0; n < CAP + 2; n++) await job(c, NEAR, n);
    expect(await rank(pro, "rebalance")).toMatchObject({ queued: Math.ceil(CAP / 2) });
    expect(await rank(free, "rebalance")).toMatchObject({ queued: CAP });
    await drain();
    expect(lane.pending.get(pro) ?? []).toEqual([]);
    const proRows = await db.select().from(schema.matches).where(eq(schema.matches.userId, pro));
    expect(proRows).toHaveLength(Math.ceil(CAP / 2));
    expect(proRows.every((m) => m.selection === "rebalance")).toBe(true);
    // A second pick the same day finds the cap partly spent and the best jobs scored: it takes the next ones.
    expect(await rank(pro, "rebalance")).toMatchObject({ queued: Math.ceil(CAP / 2) });
  });

  it("the 00:10 tick queues one rank job per eligible user, Max and Pro first, deduped per hour", async () => {
    const free = await candidate();
    const starter = await candidate({ plan: "starter" });
    const pro = await candidate({ plan: "pro" });
    const max = await candidate({ plan: "max" });
    await candidate({ session: false }); // not active in 14 days: not eligible
    expect(await scoring.processRankTick(new Date("2026-12-03T00:10:00Z"))).toEqual({ queued: 4 });
    expect(enqueue.mock.calls.map((c) => c[1])).toEqual([max, pro, starter, free].map((userId) => ({ userId, pick: "rebalance" })));
    expect(enqueue.mock.calls.every(([name, data, jobId]) => name === "rank-user" && jobId === `rank-${(data as { userId: string }).userId}-2026120300`)).toBe(true);
  });

  it("a rank with no preferences stores nothing; erasing the user removes the ranked list", async () => {
    const id = await seedUser(db, { credits: 5 });
    expect(await ranking.rankUser(id)).toBeNull();
    const ranked = await candidate();
    await job(await company());
    await ranking.rankUser(ranked);
    expect(await ranksOf(ranked)).toBeDefined();
    await db.delete(schema.user).where(eq(schema.user.id, ranked));
    expect(await ranksOf(ranked)).toBeUndefined();
  });

  it("RANKED_PICK=0 restores today's backfill and the fan-out to every plan; the rank still runs but picks nothing", async () => {
    const { resetEnvCache } = await import("../src/lib/env");
    process.env.RANKED_PICK = "0";
    resetEnvCache();
    try {
      const free = await candidate();
      const c = await company();
      const jobId = await job(c);
      expect(await fanOut(jobId)).toBe(1);
      expect(scoredUsers()).toEqual([free]);

      await job(c, NEAR, 1);
      expect(await scoring.processScoreMatches({ data: { backfillUserId: free } } as Parameters<typeof scoring.processScoreMatches>[0])).toEqual({ queued: 1 });
      expect(enqueue).not.toHaveBeenCalled();
      lane.pending.clear();
      expect(await rank(free, "rebalance")).toEqual({ ranked: 2, queued: 0 });
    } finally {
      process.env.RANKED_PICK = "1";
      resetEnvCache();
    }
  });
});
