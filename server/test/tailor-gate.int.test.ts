import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/client";
import type { SessionUser } from "../src/lib/auth";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * INV-1 on the routes that send a posting to a model for one job (T-017.3, critic): a match under the user's bar is not
 * a way in. Tailoring (POST /jobs/:id/tailor, POST /resumes/tailor) and Resume Writer suggestions with a jobId answer
 * 404 for a feed below_bar match with no model call; a pasted link (manual_url) below the bar still tailors ("Tailor
 * anyway"), and so does a new match. The deterministic fit stays readable for any match.
 */
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("tailorgate");
const tailorResume = vi.hoisted(() => vi.fn(async () => ({ kept: [], rejected: [] })));
vi.mock("../src/services/tailor", async (orig) => ({ ...(await orig<typeof import("../src/services/tailor")>()), tailorResume }));
const chatJson = vi.hoisted(() => vi.fn());
vi.mock("../src/services/llm", async (orig) => ({ ...(await orig<typeof import("../src/services/llm")>()), chatJson }));

const { createApp } = await import("../src/app");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");

describe.skipIf(!hasTestDb)("tailoring respects the fit gate (INV-1)", () => {
  let tdb: Db;
  let me: SessionUser;
  let app: ReturnType<typeof createApp>;
  let n = 0;

  beforeAll(async () => {
    tdb = await testDb("tailorgate");
  });
  afterAll(async () => {
    if (tdb) await resetDb(tdb);
    await closeDb();
    await closeTestDbs();
  });
  beforeEach(async () => {
    await resetDb(tdb);
    tailorResume.mockClear();
    chatJson.mockReset();
    const id = await seedUser(tdb);
    me = { id, email: `${id}@test.local`, name: "Sample Applicant", emailVerified: true };
    await tdb.insert(schema.profiles).values({ userId: id, forwardingAddress: `u-${id}@replies.test` });
    const user = me;
    app = createApp({ auth: { handler: async () => new Response(null), getSession: async () => ({ user, sessionId: "s", createdAt: new Date() }) }, corsOrigins: [], healthChecks: {} });
    // A confirmed fact, so a tailor that gets through calls the model.
    await tdb.insert(schema.facts).values({ userId: id, kind: "skill", text: "SQL", confirmed: true });
  });

  const jobWith = async (match: { status: "new" | "below_bar"; source: "pipeline" | "manual_url" }) => {
    n += 1;
    const [company] = await tdb.insert(schema.companies).values({ name: `Sample Co ${n}`, ats: "greenhouse", boardToken: `sample-co-${n}` }).returning();
    const [job] = await tdb
      .insert(schema.jobs)
      .values({ companyId: company!.id, externalId: String(n), title: "Data Analyst", descriptionText: "SQL.", applyUrl: `https://job-boards.greenhouse.io/sample-co-${n}/jobs/${n}` })
      .returning();
    await tdb
      .insert(schema.matches)
      .values({ userId: me.id, jobId: job!.id, passedFilters: true, score: match.status === "below_bar" ? 40 : 85, selection: match.source === "manual_url" ? "import" : "ranked", ...match });
    return job!.id;
  };
  const matchOf = async (jobId: string) => (await tdb.select().from(schema.matches).where(eq(schema.matches.jobId, jobId)))[0]!;

  it("a feed match below the bar: tailor and job suggestions are 404 with no model call; its fit still reads", async () => {
    const jobId = await jobWith({ status: "below_bar", source: "pipeline" });
    expect((await request(app).post(`/api/jobs/${jobId}/tailor`)).status).toBe(404);
    expect((await request(app).post("/api/resumes/tailor").send({ jobId })).status).toBe(404);
    expect((await request(app).post("/api/resume/suggestions").send({ scope: "resume", jobId })).status).toBe(404);
    const base = (await request(app).get("/api/resumes")).body.resumes[0].id;
    expect((await request(app).post("/api/resumes/suggestions").send({ scope: "resume", resumeId: base, jobId })).status).toBe(404);
    expect(tailorResume).not.toHaveBeenCalled();
    expect(chatJson).not.toHaveBeenCalled();
    expect((await request(app).get(`/api/jobs/${jobId}/fit`)).status).toBe(200);
  });

  it("a pasted link below the bar still tailors (Tailor anyway), and so does a new match", async () => {
    for (const match of [{ status: "below_bar", source: "manual_url" }, { status: "new", source: "pipeline" }] as const) {
      const jobId = await jobWith(match);
      const res = await request(app).post(`/api/jobs/${jobId}/tailor`);
      expect(res.status, JSON.stringify(match)).toBe(200);
    }
    expect(tailorResume).toHaveBeenCalledTimes(2);
  });

  it("a below_bar row moved on (skipped, expired) is still not a way in: the allowlist is new, queued or manual_url (appsec M1)", async () => {
    for (const status of ["skipped", "expired"] as const) {
      const jobId = await jobWith({ status: "below_bar", source: "pipeline" });
      // The database as the system or an old skip left it; the API no longer makes the skipped one (next test).
      await tdb.update(schema.matches).set({ status }).where(eq(schema.matches.jobId, jobId));
      expect((await request(app).post(`/api/jobs/${jobId}/tailor`)).status, status).toBe(404);
      expect((await request(app).post("/api/resumes/tailor").send({ jobId })).status, status).toBe(404);
    }
    expect(tailorResume).not.toHaveBeenCalled();
    expect(chatJson).not.toHaveBeenCalled();
  });

  it("skip refuses a pipeline match under the bar (404), so skip then queue is 404 too; a pasted link under the bar stays skippable", async () => {
    const jobId = await jobWith({ status: "below_bar", source: "pipeline" });
    const m = await matchOf(jobId);
    expect((await request(app).post(`/api/matches/${m.id}/skip`)).status).toBe(404);
    expect((await matchOf(jobId)).status).toBe("below_bar");
    expect((await request(app).post(`/api/matches/${m.id}/queue`)).status).toBe(404);
    expect(await tdb.select().from(schema.applications).where(eq(schema.applications.jobId, jobId))).toEqual([]);
    expect(tailorResume).not.toHaveBeenCalled();

    const pasted = await jobWith({ status: "below_bar", source: "manual_url" });
    expect((await request(app).post(`/api/jobs/${pasted}/tailor`)).status).toBe(200);
    const pm = await matchOf(pasted);
    expect((await request(app).post(`/api/matches/${pm.id}/skip`)).status).toBe(200);
    expect((await matchOf(pasted)).status).toBe("skipped");
  });
});
