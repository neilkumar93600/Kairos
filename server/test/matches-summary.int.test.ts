import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, getPlan } from "@auto-career/shared";
import type { Db } from "../src/db/client";
import type { SessionUser } from "../src/lib/auth";
import { userDailyUsage } from "../src/db/schema/platform";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * T-017.1: GET /api/matches?include=below_bar and GET /api/matches/summary against Postgres. Another user's rows are
 * seeded beside the caller's in every case and must never be returned or counted (INV-11).
 */
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("matches_summary");
delete process.env.ANTHROPIC_API_KEY;

const { createApp } = await import("../src/app");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");

describe.skipIf(!hasTestDb)("matches summary and below_bar browse", () => {
  let tdb: Db;
  let me: SessionUser;
  let other: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    tdb = await testDb("matches_summary");
  });
  afterAll(async () => {
    if (tdb) await resetDb(tdb);
    await closeDb();
    await closeTestDbs();
  });

  const prefs = (fitThreshold: number) => ({ ...DEFAULT_PREFERENCES, roles: ["Software Engineer"], workAuthorization: "citizen_or_pr", fitThreshold });

  beforeEach(async () => {
    await resetDb(tdb);
    const id = await seedUser(tdb);
    other = await seedUser(tdb);
    me = { id, email: `${id}@test.local`, name: "Test User", emailVerified: true };
    await tdb.insert(schema.profiles).values([
      { userId: id, forwardingAddress: `u-${id}@replies.test`, preferences: prefs(85) as never },
      { userId: other, forwardingAddress: `u-${other}@replies.test`, preferences: prefs(60) as never },
    ]);
    const user = me;
    app = createApp({
      auth: { handler: async () => new Response(null, { status: 404 }), getSession: async () => ({ user, sessionId: "s", createdAt: new Date() }) },
      corsOrigins: [],
      healthChecks: {},
    });
  });

  const job = async () => {
    const [company] = await tdb.insert(schema.companies).values({ name: "Acme", ats: "greenhouse", boardToken: `acme-${randomUUID().slice(0, 8)}` }).returning();
    const [row] = await tdb
      .insert(schema.jobs)
      .values({ companyId: company!.id, externalId: randomUUID(), title: "Engineer", descriptionText: "Build APIs.", applyUrl: "https://job-boards.greenhouse.io/acme/jobs/1" })
      .returning();
    return row!.id;
  };
  const match = async (userId: string, status: "new" | "below_bar" | "skipped", score: number, scoredAt = new Date()) =>
    (await tdb.insert(schema.matches).values({ userId, jobId: await job(), passedFilters: true, status, score, scoredAt }).returning({ id: schema.matches.id }))[0]!.id;

  it("counts only the caller's rows scored today, with the best under the bar", async () => {
    await match(me.id, "below_bar", 72);
    await match(me.id, "below_bar", 64);
    await match(me.id, "new", 90);
    await match(me.id, "below_bar", 80, new Date(Date.now() - 3 * 86_400_000)); // an earlier day
    await match(other, "below_bar", 79);
    await match(other, "below_bar", 50);
    await tdb.insert(schema.facts).values([
      { userId: me.id, kind: "skill", text: "Go", confirmed: true },
      { userId: me.id, kind: "skill", text: "SQL", confirmed: false },
      { userId: me.id, kind: "skill", text: "Kafka", confirmed: false },
      { userId: other, kind: "skill", text: "Rust", confirmed: false },
    ]);

    const res = await request(app).get("/api/matches/summary");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ scoredToday: 3, bestBelowBar: 72, fitBar: 85, dailyCap: expect.any(Number), capReached: false, factsWaiting: 2 });
    // The free plan's cap from plans.ts, under the MATCHING_DAILY_CAP_MAX ceiling (INV-10).
    expect(res.body.dailyCap).toBeGreaterThan(0);
    expect(res.body.dailyCap).toBeLessThanOrEqual(getPlan("free").dailyScoringCap);
  });

  it("says the cap is reached from the caller's own usage row only", async () => {
    const day = new Date().toISOString().slice(0, 10);
    await tdb.insert(userDailyUsage).values({ userId: other, day, scored: 10_000 });
    expect((await request(app).get("/api/matches/summary")).body.capReached).toBe(false);
    await tdb.insert(userDailyUsage).values({ userId: me.id, day, scored: 10_000 });
    expect((await request(app).get("/api/matches/summary")).body.capReached).toBe(true);
  });

  it("is all zeros for a new account", async () => {
    const res = await request(app).get("/api/matches/summary");
    expect(res.body).toMatchObject({ scoredToday: 0, bestBelowBar: null, fitBar: 85, capReached: false, factsWaiting: 0 });
  });

  it("returns below_bar only when asked, never another user's, and never skipped", async () => {
    const above = await match(me.id, "new", 90);
    const under = await match(me.id, "below_bar", 72);
    await match(me.id, "skipped", 70);
    await match(other, "below_bar", 79);

    const plain = await request(app).get("/api/matches");
    expect(plain.body.matches.map((m: { id: string }) => m.id)).toEqual([above]);

    const all = await request(app).get("/api/matches?include=below_bar");
    expect(all.status).toBe(200);
    expect(all.body.matches.map((m: { id: string; status: string }) => [m.id, m.status])).toEqual([
      [above, "new"],
      [under, "below_bar"],
    ]);

    const junk = await request(app).get("/api/matches?include=skipped");
    expect(junk.body.matches.map((m: { id: string }) => m.id)).toEqual([above]);
  });

  it("still refuses to queue a below_bar match from the browse list (INV-1)", async () => {
    const under = await match(me.id, "below_bar", 72);
    expect((await request(app).post(`/api/matches/${under}/queue`)).status).toBe(404);
  });
});
