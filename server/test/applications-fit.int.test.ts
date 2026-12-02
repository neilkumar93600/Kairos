import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/** GET /api/applications carries fit from the user's own match; another user's match on the same job never joins (INV-11). */
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("applications_fit");
const { createApp } = await import("../src/app");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");

describe.skipIf(!hasTestDb)("applications list fit", () => {
  let app: ReturnType<typeof createApp>;
  let jobWithMatch: string;
  let jobWithoutMatch: string;
  let jobOnlyOtherMatched: string;

  beforeAll(async () => {
    const tdb = await testDb("applications_fit");
    await resetDb(tdb);
    const me = await seedUser(tdb, { id: "fit-me" });
    const other = await seedUser(tdb, { id: "fit-other" });
    const [company] = await tdb.insert(schema.companies).values({ name: "Fit Inc", ats: "greenhouse", boardToken: "fit" }).returning();
    const jobs = await tdb
      .insert(schema.jobs)
      .values(["a", "b", "c"].map((x) => ({ companyId: company!.id, externalId: x, title: `Job ${x}`, descriptionText: "d", applyUrl: `https://boards.greenhouse.io/fit/jobs/${x}` })))
      .returning({ id: schema.jobs.id });
    [jobWithMatch, jobWithoutMatch, jobOnlyOtherMatched] = jobs.map((j) => j.id) as [string, string, string];
    const [mine] = await tdb
      .insert(schema.matches)
      .values({ userId: me, jobId: jobWithMatch, passedFilters: true, score: 88, reasons: ["mine one", "mine two"], status: "queued" })
      .returning({ id: schema.matches.id });
    // The other user scored the same jobs differently; none of it may reach me.
    await tdb.insert(schema.matches).values([
      { userId: other, jobId: jobWithMatch, passedFilters: true, score: 12, reasons: ["other's reason"] },
      { userId: other, jobId: jobOnlyOtherMatched, passedFilters: true, score: 99, reasons: ["other's secret"] },
    ]);
    await tdb.insert(schema.applications).values([
      { userId: me, jobId: jobWithMatch, matchId: mine!.id },
      { userId: me, jobId: jobWithoutMatch },
      { userId: me, jobId: jobOnlyOtherMatched },
    ]);
    app = createApp({
      auth: { handler: async () => new Response(null), getSession: async () => ({ user: { id: me, email: "m@test.local", name: "M", emailVerified: true }, sessionId: "s", createdAt: new Date() }) },
      corsOrigins: [],
      healthChecks: {},
    });
  });

  afterAll(async () => {
    await closeDb();
    await closeTestDbs();
  });

  it("returns my match's fit, null without a match, and never another user's match", async () => {
    const res = await request(app).get("/api/applications");
    expect(res.status).toBe(200);
    const byJob = new Map((res.body.applications as { job: { id: string }; fit: unknown }[]).map((r) => [r.job.id, r.fit]));
    expect(byJob.get(jobWithMatch)).toEqual({ score: 88, reasons: ["mine one", "mine two"] });
    expect(byJob.get(jobWithoutMatch)).toBeNull();
    expect(byJob.get(jobOnlyOtherMatched)).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("other's");
    expect(res.body.applications).toHaveLength(3);
  });
});
