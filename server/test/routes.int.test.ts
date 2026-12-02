import { randomUUID } from "node:crypto";
import { and, count, desc, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES, type ApplicationAnswer, type ResumeInput, type ResumeLine } from "@auto-career/shared";
import type { Db } from "../src/db/client";
import type { SessionUser } from "../src/lib/auth";
import { userDailyUsage } from "../src/db/schema/platform";
import { AgentError } from "../src/llm/errors";
import { SafeFetchError } from "../src/services/safe-fetch";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * Route and worker tests against a throwaway Postgres (test/helpers/test-db.ts). Skipped unless TEST_DATABASE_URL is set:
 *   TEST_DATABASE_URL=postgres://kairos:kairos@localhost:55432/kairos_test npx vitest run test/routes.int.test.ts
 * Never reaches a job board or Anthropic: the posting fetch and tailoring are mocked, and the API key is removed.
 */

// Before anything can call env() or db(): the routes' global client must point at this file's own database.
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("routes");
delete process.env.ANTHROPIC_API_KEY;

const tailorResume = vi.hoisted(() => vi.fn());
vi.mock("../src/services/tailor", async (orig) => ({ ...(await orig<typeof import("../src/services/tailor")>()), tailorResume }));
const scoreFit = vi.hoisted(() => vi.fn());
vi.mock("../src/services/fit", async (orig) => ({ ...(await orig<typeof import("../src/services/fit")>()), scoreFit }));
const fetchPostingFromBoard = vi.hoisted(() => vi.fn());
vi.mock("../src/services/job-import", async (orig) => ({ ...(await orig<typeof import("../src/services/job-import")>()), fetchPostingFromBoard }));

const { createApp } = await import("../src/app");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");
const { processTailorApplication } = await import("../src/jobs/tailor-application");

describe.skipIf(!hasTestDb)("routes and workers against Postgres", () => {
  let tdb: Db;
  let me: SessionUser;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    tdb = await testDb("routes");
    await resetDb(tdb);
  });

  afterAll(async () => {
    if (tdb) await resetDb(tdb);
    await closeDb();
    await closeTestDbs();
  });

  beforeEach(async () => {
    await resetDb(tdb);
    vi.clearAllMocks();
    const id = await seedUser(tdb);
    me = { id, email: `${id}@test.local`, name: "Test User", emailVerified: true };
    await tdb.insert(schema.profiles).values({ userId: id, forwardingAddress: `u-${id}@replies.test`, city: "Austin" });
    const user = me;
    app = createApp({
      auth: { handler: async () => new Response(null, { status: 404 }), getSession: async () => ({ user, sessionId: "s", createdAt: new Date() }) },
      corsOrigins: [],
      healthChecks: {},
    });
  });

  const fact = async (text: string, confirmed: boolean) =>
    (await tdb.insert(schema.facts).values({ userId: me.id, kind: "role", text, confirmed }).returning({ id: schema.facts.id }))[0]!.id;

  /** A company, a job and a draft application for the signed-in user. */
  async function draft(over: { resumeLines?: ResumeLine[]; answers?: ApplicationAnswer[] } = {}) {
    const [company] = await tdb.insert(schema.companies).values({ name: "Acme", ats: "greenhouse", boardToken: `acme-${randomUUID().slice(0, 8)}` }).returning();
    const [job] = await tdb
      .insert(schema.jobs)
      .values({ companyId: company!.id, externalId: "1", title: "Engineer", descriptionText: "Build APIs.", applyUrl: "https://job-boards.greenhouse.io/acme/jobs/1" })
      .returning();
    const [application] = await tdb.insert(schema.applications).values({ userId: me.id, jobId: job!.id, ...over }).returning();
    return application!;
  }

  /** The user's default base resume (WP-17: GET and PUT /api/resume alias it), in a default resume profile. */
  async function seedBase(document: ResumeInput) {
    const [p] = await tdb.insert(schema.resumeProfiles).values({ userId: me.id, name: "Main", isDefault: true, sourceText: "" }).returning();
    return (await tdb.insert(schema.resumes).values({ userId: me.id, resumeProfileId: p!.id, isDefault: true, document }).returning())[0]!;
  }
  /** Stored documents, to assert a refused save stored nothing. */
  const storedDocs = async () => (await tdb.select({ d: schema.resumes.document }).from(schema.resumes)).map((r) => JSON.stringify(r.d));

  const doc = (factId: string, headingFactId: string | null = null): ResumeInput => ({
    name: "Base resume",
    density: "comfortable",
    contact: { name: "Test User", email: me.email, phone: "", location: "", links: [] },
    sections: [
      {
        id: "exp",
        kind: "experience",
        title: "Experience",
        hidden: false,
        entries: [
          {
            id: "e1",
            heading: "Engineer at Initech",
            subheading: null,
            meta: null,
            headingFactId,
            hidden: false,
            lines: [{ id: "l1", section: "Experience", text: "Built billing", factIds: [factId] }],
          },
        ],
      },
    ],
  });

  describe("GET /api/resume", () => {
    it("stores the default built from confirmed facts once, and returns the same row after", async () => {
      const confirmed = await fact("Engineer at Initech", true);
      await fact("Unconfirmed role", false);
      const res = await request(app).get("/api/resume");
      expect(res.status).toBe(200);
      expect(res.body.resume.contact).toMatchObject({ name: "Test User", email: me.email, location: "Austin" });
      const headings = (res.body.resume as ResumeInput).sections.flatMap((s) => s.entries.map((e) => e.headingFactId));
      expect(headings).toEqual([confirmed]);
      const again = await request(app).get("/api/resume");
      expect(again.body.resume.id).toBe(res.body.resume.id);
      expect((await tdb.select({ n: count() }).from(schema.resumes))[0]!.n).toBe(1);
    });
  });

  describe("PUT /api/resume contact write-back", () => {
    it("writes phone, city and links back to the profile that application forms read", async () => {
      const confirmed = await fact("Built billing", true);
      const body = { ...doc(confirmed), contact: { name: "Test User", email: me.email, phone: "555-0100", location: "Denver", links: ["github.com/tu"] } };
      expect((await request(app).put("/api/resume").send(body)).status).toBe(200);
      const [p] = await tdb.select().from(schema.profiles).where(eq(schema.profiles.userId, me.id));
      expect(p).toMatchObject({ phone: "555-0100", city: "Denver", githubUrl: "https://github.com/tu" });
    });
  });

  describe("PUT /api/resume", () => {
    it("422s truth_lock with the offending line ids, then saves with a confirmed fact and keeps 50 revisions", async () => {
      const unconfirmed = await fact("Unconfirmed role", false);
      const bad = await request(app).put("/api/resume").send(doc(unconfirmed));
      expect(bad.status).toBe(422);
      expect(bad.body.error).toMatchObject({ code: "truth_lock", details: { lineIds: ["l1"] } });
      expect(await storedDocs()).not.toContain(JSON.stringify(doc(unconfirmed)));

      const confirmed = await fact("Built billing", true);
      const ok = await request(app).put("/api/resume").send(doc(confirmed));
      expect(ok.status).toBe(200);
      const resumeId = ok.body.resume.id as string;
      expect(resumeId).not.toBe("default");
      const revisions = () => tdb.select({ n: count() }).from(schema.resumeRevisions).where(eq(schema.resumeRevisions.resumeId, resumeId));
      expect((await revisions())[0]!.n).toBe(1);

      // A second save within 10 minutes is coalesced: the revision keeps the state from before the burst (WP-17).
      expect((await request(app).put("/api/resume").send({ ...doc(confirmed), name: "Burst" })).status).toBe(200);
      expect((await revisions())[0]!.n).toBe(1);

      // 55 older unnamed revisions and one named, all a day old, then one more save: the prune keeps the newest 50
      // unnamed (the new one, holding the document from before this save, among them) and the named one.
      const old = Date.now() - 86_400_000;
      await tdb.update(schema.resumeRevisions).set({ createdAt: new Date(old - 5000) }).where(eq(schema.resumeRevisions.resumeId, resumeId));
      await tdb
        .insert(schema.resumeRevisions)
        .values([
          ...Array.from({ length: 55 }, (_, i) => ({ resumeId, document: doc(confirmed), createdAt: new Date(old + i * 1000) })),
          { resumeId, document: doc(confirmed), reason: "named" as const, name: "Keep me", createdAt: new Date(old - 10_000) },
        ]);
      const renamed = { ...doc(confirmed), name: "Renamed" };
      expect((await request(app).put("/api/resume").send(renamed)).status).toBe(200);
      // 50 unnamed, "Keep me", and the named system snapshot from before the base (built empty, before the fact was
      // confirmed) was refilled on the second save's load (T-017.3): named revisions are never pruned.
      expect((await revisions())[0]!.n).toBe(52);
      const [newest] = await tdb
        .select({ document: schema.resumeRevisions.document })
        .from(schema.resumeRevisions)
        .where(eq(schema.resumeRevisions.resumeId, resumeId))
        .orderBy(desc(schema.resumeRevisions.createdAt))
        .limit(1);
      expect(newest!.document.name).toBe("Burst");
      expect((await tdb.select().from(schema.resumeRevisions).where(eq(schema.resumeRevisions.name, "Keep me"))).length).toBe(1);
    });
  });

  describe("PUT /api/resume checkClaims on changed lines", () => {
    it("422s a changed line adding a detail its fact lacks, with lineIds and reasons, and stores nothing", async () => {
      const f = await fact("Built billing", true);
      const res = await request(app)
        .put("/api/resume")
        .send({ ...doc(f), sections: [{ ...doc(f).sections[0]!, entries: [{ ...doc(f).sections[0]!.entries[0]!, lines: [{ id: "l1", section: "Experience", text: "Built billing at Initech for 40 teams", factIds: [f] }] }] }] });
      expect(res.status).toBe(422);
      expect(res.body.error).toMatchObject({ code: "truth_lock", details: { lineIds: ["l1"], reasons: { l1: "number_not_in_facts" } } });
      expect((await storedDocs()).some((d) => d.includes("40 teams"))).toBe(false);
    });

    it("422s a changed line adding a percentage, tool or employer, naming the rule (WP-07 acceptance)", async () => {
      const f = await fact("Built the billing service at Nordbeam", true);
      for (const [text, rule] of [
        ["Built the billing service at Nordbeam, cutting costs 40%", "number_not_in_facts"],
        ["Built the billing service at Nordbeam on Kubernetes", "skill_not_in_facts"],
        ["Built the billing service at Initech", "entity_not_in_facts"],
      ] as const) {
        const body = doc(f);
        body.sections[0]!.entries[0]!.lines[0]!.text = text;
        const res = await request(app).put("/api/resume").send(body);
        expect(res.status, text).toBe(422);
        expect(res.body.error).toMatchObject({ code: "truth_lock", details: { lineIds: ["l1"], reasons: { l1: rule } } });
        expect((await storedDocs()).some((d) => d.includes(text))).toBe(false);
      }
    });

    it("does not re-check a line that is unchanged from the stored document", async () => {
      const f = await fact("Built billing", true);
      const legacy = doc(f);
      legacy.sections[0]!.entries[0]!.lines[0]!.text = "Built billing in 2019";
      await seedBase(legacy);
      expect((await request(app).put("/api/resume").send({ ...legacy, name: "Renamed" })).status).toBe(200);
    });
  });

  describe("PATCH /api/applications/:id", () => {
    it("rejects a line citing an unconfirmed fact and accepts one citing a confirmed fact", async () => {
      const app1 = await draft();
      const note = await fact("A note the writer made citable", false);
      const line = (factId: string): ResumeLine => ({ id: "l1", section: "Experience", text: "Built billing", factIds: [factId] });

      const bad = await request(app).patch(`/api/applications/${app1.id}`).send({ resumeLines: [line(note)] });
      expect(bad.status).toBe(422);
      expect(bad.body.error.code).toBe("truth_lock");
      const [unchanged] = await tdb.select().from(schema.applications).where(eq(schema.applications.id, app1.id));
      expect(unchanged!.resumeLines).toEqual([]);

      const confirmed = await fact("Built billing", true);
      const ok = await request(app).patch(`/api/applications/${app1.id}`).send({ resumeLines: [line(confirmed)] });
      expect(ok.status).toBe(200);
      expect(ok.body.application.resumeLines).toEqual([line(confirmed)]);
    });

    it("422s a changed line adding a percentage, tool or employer its fact lacks, names the rule, and stores nothing", async () => {
      const f = await fact("Built the billing service at Nordbeam", true);
      const app1 = await draft();
      for (const [text, rule] of [
        ["Built the billing service at Nordbeam, cutting costs 40%", "number_not_in_facts"],
        ["Built the billing service at Nordbeam on Kubernetes", "skill_not_in_facts"],
        ["Built the billing service at Initech", "entity_not_in_facts"],
      ] as const) {
        const res = await request(app)
          .patch(`/api/applications/${app1.id}`)
          .send({ resumeLines: [{ id: "l1", section: "Experience", text, factIds: [f] }] });
        expect(res.status, text).toBe(422);
        expect(res.body.error.code).toBe("truth_lock");
        expect(res.body.error.details).toEqual([expect.objectContaining({ line: expect.objectContaining({ id: "l1" }), rule })]);
      }
      const [unchanged] = await tdb.select().from(schema.applications).where(eq(schema.applications.id, app1.id));
      expect(unchanged!.resumeLines).toEqual([]);
    });

    it("checks only lines that changed: a stored line resent as is passes, the same text under a new id does not", async () => {
      const f = await fact("Built the billing service at Nordbeam", true);
      const stored: ResumeLine = { id: "l1", section: "Experience", text: "Built the billing service at Nordbeam in 2019", factIds: [f] };
      const app1 = await draft({ resumeLines: [stored] });
      expect((await request(app).patch(`/api/applications/${app1.id}`).send({ resumeLines: [stored] })).status).toBe(200);
      const moved = await request(app).patch(`/api/applications/${app1.id}`).send({ resumeLines: [{ ...stored, id: "l2" }] });
      expect(moved.status).toBe(422);
    });

    it("checks a changed cover letter against confirmed facts, allowing the company and the user's name", async () => {
      await fact("Built the billing service at Nordbeam", true);
      const app1 = await draft();
      const letter = "I built the billing service at Nordbeam and would bring that to Acme.\n\nTest User";
      const ok = await request(app).patch(`/api/applications/${app1.id}`).send({ coverLetter: letter });
      expect(ok.status).toBe(200);
      expect(ok.body.application.coverLetter).toBe(letter);

      for (const invented of ["I cut billing costs by 40% at Nordbeam.", "I built the billing service at Nordbeam with Pulumi."]) {
        const res = await request(app).patch(`/api/applications/${app1.id}`).send({ coverLetter: `${letter}\n\n${invented}` });
        expect(res.status, invented).toBe(422);
      }
      const bad = await request(app)
        .patch(`/api/applications/${app1.id}`)
        .send({ coverLetter: `${letter}\n\nAt Initech I cut costs by 40%.` });
      expect(bad.status).toBe(422);
      expect(bad.body.error.code).toBe("truth_lock");
      expect(bad.body.error.message).toContain("cover letter");
      expect(bad.body.error.details).toEqual([expect.objectContaining({ coverLetter: true, rule: expect.any(String) })]);
      const [row] = await tdb.select().from(schema.applications).where(eq(schema.applications.id, app1.id));
      expect(row!.coverLetter).toBe(letter);
    });
  });

  describe("POST /api/applications/:id/drafts", () => {
    it("422s profile_only for a sensitive label, even from a saved answer", async () => {
      const app1 = await draft({
        answers: [{ fieldKey: "auth", label: "Are you legally able to work in the US?", value: "", source: "saved_answer" }],
      });
      const res = await request(app).post(`/api/applications/${app1.id}/drafts`).send({ kind: "answer", fieldKey: "auth" });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("profile_only");
    });

    it("still 422s profile_only for Email after a PATCH rewrote every answer's source to user_edit (resume-44)", async () => {
      const app1 = await draft({ answers: [{ fieldKey: "email", label: "Email", value: me.email, source: "profile" }] });
      const patched = await request(app)
        .patch(`/api/applications/${app1.id}`)
        .send({ answers: [{ fieldKey: "email", label: "Email", value: me.email, source: "profile" }] });
      expect(patched.body.application.answers[0].source).toBe("user_edit");
      const res = await request(app).post(`/api/applications/${app1.id}/drafts`).send({ kind: "answer", fieldKey: "email" });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("profile_only");
    });
  });

  it("GET /api/profile and PUT /api/profile/contact return the frozen columns only, never the sensitive ones (WP-12)", async () => {
    await tdb
      .update(schema.profiles)
      .set({ sensitiveAnswersEnc: Buffer.alloc(40, 1), normalizedEmailHash: "a".repeat(64) })
      .where(eq(schema.profiles.userId, me.id));
    const keys = ["userId", "phone", "city", "country", "linkedinUrl", "githubUrl", "portfolioUrl", "preferences", "goals", "targetRoles", "targetCompanies", "onboardingStep", "forwardingAddress", "createdAt", "updatedAt"];
    const got = await request(app).get("/api/profile");
    expect(Object.keys(got.body.profile).sort()).toEqual([...keys].sort());
    const contact = { phone: null, city: "Austin", country: null, linkedinUrl: "javascript:alert(1)", githubUrl: null, portfolioUrl: null };
    expect((await request(app).put("/api/profile/contact").send(contact)).status).toBe(422);
    const put = await request(app).put("/api/profile/contact").send({ ...contact, linkedinUrl: "https://www.linkedin.com/in/me" });
    expect(Object.keys(put.body.profile).sort()).toEqual([...keys].sort());
  });

  describe("POST and PATCH /api/profile/facts run as the user (facts_guard, WP-12)", () => {
    it("creates a confirmed fact in the user's words, and edits and unconfirms it", async () => {
      const created = await request(app).post("/api/profile/facts").send({ kind: "skill", text: "TypeScript services" });
      expect(created.status).toBe(201);
      expect(created.body.fact).toMatchObject({ confirmed: true, assertedBy: "user" });
      expect(created.body.fact.confirmedAt).toBeTruthy();

      const id = created.body.fact.id as string;
      const edited = await request(app).patch(`/api/profile/facts/${id}`).send({ text: "TypeScript and Go services" });
      expect(edited.status).toBe(200);
      expect(edited.body.fact).toMatchObject({ text: "TypeScript and Go services", confirmed: true });

      const unconfirmed = await request(app).patch(`/api/profile/facts/${id}`).send({ confirmed: false });
      expect(unconfirmed.body.fact).toMatchObject({ confirmed: false, confirmedAt: null });
    });

    it("confirms an imported fact, which keeps its import provenance until the user edits it", async () => {
      const id = await fact("A parsed fact", false);
      const res = await request(app).patch(`/api/profile/facts/${id}`).send({ confirmed: true });
      expect(res.body.fact).toMatchObject({ confirmed: true, assertedBy: "import" });
    });
  });

  describe("DELETE /api/profile/facts/:id (database-v09)", () => {
    const remaining = async (id: string) => (await tdb.select().from(schema.facts).where(eq(schema.facts.id, id))).length;

    it("409s fact_cited for a confirmed fact an application's resume lines cite, and keeps it", async () => {
      const f = await fact("Built billing", true);
      await draft({ resumeLines: [{ id: "l1", section: "Experience", text: "Built billing", factIds: [f] }] });
      const res = await request(app).delete(`/api/profile/facts/${f}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("fact_cited");
      expect(await remaining(f)).toBe(1);
    });

    it("409s fact_cited for a confirmed fact the base resume cites, by a line or an entry heading", async () => {
      const line = await fact("Built billing", true);
      const heading = await fact("Engineer at Initech", true);
      await tdb.insert(schema.resumes).values({ userId: me.id, document: doc(line, heading) });
      for (const f of [line, heading]) {
        expect((await request(app).delete(`/api/profile/facts/${f}`)).status).toBe(409);
        expect(await remaining(f)).toBe(1);
      }
    });

    it("deletes an uncited confirmed fact, an unconfirmed one, and leaves another user's fact alone", async () => {
      const cited = await fact("Built billing", true);
      await draft({ resumeLines: [{ id: "l1", section: "Experience", text: "Built billing", factIds: [cited] }] });
      const uncited = await fact("Shipped payroll", true);
      const unconfirmed = await fact("A parsed fact", false);
      for (const f of [uncited, unconfirmed]) {
        expect((await request(app).delete(`/api/profile/facts/${f}`)).status).toBe(204);
        expect(await remaining(f)).toBe(0);
      }
      const otherId = await seedUser(tdb);
      const [other] = await tdb.insert(schema.facts).values({ userId: otherId, kind: "role", text: "Theirs", confirmed: true }).returning();
      expect((await request(app).delete(`/api/profile/facts/${other!.id}`)).status).toBe(204);
      expect(await remaining(other!.id)).toBe(1);
    });
  });

  describe("POST /api/jobs/:jobId/tailor", () => {
    it("runs resume-tailor (Haiku) and maps its lines onto the base resume, metered by jobTailor (resume-34)", async () => {
      const f = await fact("Built billing", true);
      await seedBase(doc(f));
      const app1 = await draft();
      tailorResume.mockResolvedValue({ kept: [{ id: "t1", section: "Experience", text: "Built the billing service", factIds: [f] }], rejected: [] });
      const res = await request(app).post(`/api/jobs/${app1.jobId}/tailor`);
      expect(res.status).toBe(200);
      expect(res.body.suggestions).toEqual([expect.objectContaining({ action: "rewrite", lineId: "l1", before: "Built billing", after: "Built the billing service", factIds: [f] })]);
      expect(res.headers["kairos-allowance"]).toMatch(/^feature=jobTailor;used=1;limit=5;resets=/);
      expect(tailorResume).toHaveBeenCalledTimes(1);
      expect(tailorResume.mock.calls[0]![0]).toEqual([expect.objectContaining({ id: f })]);
      // Release N, before migration 0011: no copy can be saved, so the frozen alias answers as before (proposals against
      // the default base, nothing saved), and POST /resumes/tailor answers 503 resumes_user_uq with no Retry-After.
      expect(res.body.resume).toMatchObject({ kind: "base", isDefault: true });
      expect(await tdb.select().from(schema.resumes).where(eq(schema.resumes.kind, "tailored"))).toEqual([]);
      const direct = await request(app).post("/api/resumes/tailor").send({ jobId: app1.jobId });
      expect(direct.status).toBe(503);
      expect(direct.body.error).toMatchObject({ code: "service_unavailable", details: { reason: "resumes_user_uq" } });
      expect(direct.headers["retry-after"]).toBeUndefined();
    });
  });

  describe("POST /api/jobs/import", () => {
    it("422s unsupported_board without fetching anything", async () => {
      const res = await request(app).post("/api/jobs/import").send({ url: "https://example.com/jobs/123" });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("unsupported_board");
      expect(fetchPostingFromBoard).not.toHaveBeenCalled();
    });

    it("creates the company inactive, so a pasted board is never scored for anyone else", async () => {
      fetchPostingFromBoard.mockResolvedValue({
        externalId: "4012345",
        title: "Software Engineer",
        location: "Remote",
        remote: true,
        department: null,
        descriptionText: "Build APIs.",
        applyUrl: "https://boards.greenhouse.io/newco/jobs/4012345",
        postedAt: null,
        salaryMinUsd: null,
        salaryMaxUsd: null,
        raw: {},
      });
      const res = await request(app).post("/api/jobs/import").send({ url: "https://boards.greenhouse.io/newco/jobs/4012345" });
      expect(res.status).toBe(200);
      expect(fetchPostingFromBoard).toHaveBeenCalledWith("greenhouse", "newco", "4012345", undefined);
      const [company] = await tdb.select().from(schema.companies).where(and(eq(schema.companies.ats, "greenhouse"), eq(schema.companies.boardToken, "newco")));
      expect(company!.active).toBe(false);
    });
  });

  describe("POST /api/jobs/import, WP-23", () => {
    const posting = { externalId: "4012345", title: "Software Engineer", location: "Remote", remote: true, department: null, descriptionText: "Build APIs.", applyUrl: "https://job-boards.greenhouse.io/embed/job_app?for=newco&token=4012345", postedAt: null, salaryMinUsd: null, salaryMaxUsd: null, raw: {} };
    const URL_OK = "https://boards.greenhouse.io/newco/jobs/4012345";
    const prefs = { ...DEFAULT_PREFERENCES, roles: ["Software Engineer"], workAuthorization: "citizen_or_pr" };
    const importIt = (url = URL_OK) => request(app).post("/api/jobs/import").send({ url });

    it("stores a gate failure as below_bar, server-only, and Tailor anyway still queues it, marked an override", async () => {
      await tdb.update(schema.profiles).set({ preferences: { ...prefs, excludedKeywords: ["APIs"] } as never }).where(eq(schema.profiles.userId, me.id));
      fetchPostingFromBoard.mockResolvedValue(posting);
      const res = await importIt();
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ matchId: null, fit: { passed: false, reasons: ['Mentions excluded keyword "APIs"'] } });
      const [m] = await tdb.select().from(schema.matches).where(eq(schema.matches.userId, me.id));
      expect(m).toMatchObject({ status: "below_bar", passedFilters: false, source: "manual_url", selection: "import" });

      const fit = await request(app).get(`/api/jobs/${res.body.jobId}/fit`);
      expect(fit.status).toBe(200);
      expect(fit.body.matchId).toBe(m!.id);
      const queued = await request(app).post(`/api/matches/${m!.id}/queue`);
      expect(queued.status).toBe(201);
      const [a] = await tdb.select().from(schema.applications).where(eq(schema.applications.userId, me.id));
      expect(a!.gateOverride).toBe(true);
    });

    // Contract round 1: refused call, then re-import, then scored and in the feed.
    it("an import the gateway refused is scored by the next import, and reaches the feed", async () => {
      await tdb.update(schema.profiles).set({ preferences: prefs as never }).where(eq(schema.profiles.userId, me.id));
      await fact("Build APIs", true);
      fetchPostingFromBoard.mockResolvedValue(posting);
      scoreFit.mockRejectedValueOnce(new AgentError("llm_paused", "all model calls are paused", false));

      const first = await importIt();
      expect(first.status).toBe(200);
      expect(first.body.fit).toEqual({ passed: true, reasons: [] });
      const [stored] = await tdb.select().from(schema.matches).where(eq(schema.matches.userId, me.id));
      expect(stored).toMatchObject({ status: "new", score: null, id: first.body.matchId });
      const empty = await request(app).get("/api/matches");
      expect(empty.status).toBe(200);
      expect(empty.body.matches).toEqual([]);
      // The refused call took no slot.
      const usage = await tdb.select().from(userDailyUsage).where(eq(userDailyUsage.userId, me.id));
      expect(usage.reduce((n, u) => n + u.scored, 0)).toBe(0);

      scoreFit.mockResolvedValueOnce({ score: 90, reasons: ["Strong match"], promptVersion: 3 });
      const second = await importIt();
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ matchId: stored!.id, fit: { passed: true, reasons: [] } });
      const [after] = await tdb.select().from(schema.matches).where(eq(schema.matches.userId, me.id));
      expect(after).toMatchObject({ status: "new", score: 90, reasons: ["Strong match"], scorerVersion: "fit-scorer@v3", source: "manual_url", selection: "import" });
      expect(after!.prerankScore).not.toBeNull();
      const feed = await request(app).get("/api/matches");
      expect(feed.status).toBe(200);
      expect(feed.body.matches.map((m: { id: string }) => m.id)).toEqual([stored!.id]);
      // The jobs page filters read these (T-012); present as keys even when the board gave no hint.
      expect(Object.keys(feed.body.matches[0].job)).toEqual(expect.arrayContaining(["seniorityHint", "salaryMinUsd", "salaryMaxUsd", "sponsorshipHint", "department"]));
      expect(scoreFit).toHaveBeenCalledTimes(2);

      // Scored now: a third import pays nothing.
      await importIt();
      expect(scoreFit).toHaveBeenCalledTimes(2);
    });

    it("a re-import under the bar stores below_bar, out of the feed", async () => {
      await tdb.update(schema.profiles).set({ preferences: prefs as never }).where(eq(schema.profiles.userId, me.id));
      await fact("Build APIs", true);
      fetchPostingFromBoard.mockResolvedValue(posting);
      scoreFit.mockRejectedValueOnce(new AgentError("llm_paused", "all model calls are paused", false));
      await importIt();
      scoreFit.mockResolvedValueOnce({ score: 60, reasons: ["Thin"] });
      const second = await importIt();
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ matchId: null, fit: { passed: false } });
      const [after] = await tdb.select().from(schema.matches).where(eq(schema.matches.userId, me.id));
      expect(after).toMatchObject({ status: "below_bar", score: 60 });
    });

    it("keeps an import when the scorer cannot run, unscored and out of the feed", async () => {
      await tdb.update(schema.profiles).set({ preferences: prefs as never }).where(eq(schema.profiles.userId, me.id));
      fetchPostingFromBoard.mockResolvedValue(posting);
      const res = await importIt(); // no confirmed fact, so no model call
      expect(res.status).toBe(200);
      expect(res.body.fit).toEqual({ passed: true, reasons: [] });
      const [m] = await tdb.select().from(schema.matches).where(eq(schema.matches.userId, me.id));
      expect(m).toMatchObject({ status: "new", score: null, id: res.body.matchId });
      const feed = await request(app).get("/api/matches");
      expect(feed.status).toBe(200);
      expect(feed.body.matches).toEqual([]);
    });

    it("a refused board fetch is a 503 with no URL in it, and refunds the allowance", async () => {
      fetchPostingFromBoard.mockRejectedValue(new SafeFetchError("ssrf_redirect", 302));
      const res = await importIt();
      expect(res.status).toBe(503);
      expect(res.body.error).toMatchObject({ code: "service_unavailable", details: { reason: "board_unavailable" } });
      expect(JSON.stringify(res.body)).not.toContain("greenhouse.io");
      expect(await tdb.select().from(schema.companies)).toEqual([]);
    });

    it("queues an unreadable link as host and path only, counts repeats, and never fetches it", async () => {
      const url = "https://careers.example.com/jobs/1?token=secret&name=ann";
      expect((await importIt(url)).status).toBe(422);
      expect((await importIt(url)).status).toBe(422);
      const rows = await tdb.select().from(schema.boardRequests);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ userId: me.id, host: "careers.example.com", path: "/jobs/1", timesSeen: 2, status: "open", detectedAts: null });
      expect(JSON.stringify(rows[0])).not.toContain("secret");
      expect(fetchPostingFromBoard).not.toHaveBeenCalled();
    });

    it("stops queueing at 50 open links for one user, and still answers 422", async () => {
      await tdb.insert(schema.boardRequests).values(Array.from({ length: 50 }, (_, n) => ({ userId: me.id, host: "a.example", path: `/${n}` })));
      expect((await importIt("https://b.example/new")).status).toBe(422);
      expect(await tdb.select().from(schema.boardRequests)).toHaveLength(50);
    });

    it("reads a gh_jid link through the company on that domain, without fetching the page", async () => {
      await tdb.insert(schema.companies).values({ name: "Stripe", ats: "greenhouse", boardToken: "stripe", domains: ["stripe.com"] });
      fetchPostingFromBoard.mockResolvedValue(posting);
      const res = await importIt("https://www.stripe.com/jobs/search?gh_jid=4012345");
      expect(res.status).toBe(200);
      expect(fetchPostingFromBoard).toHaveBeenCalledWith("greenhouse", "stripe", "4012345", undefined);
      expect(await tdb.select().from(schema.boardRequests)).toEqual([]);
    });

    it("stores a Lever EU board in its region", async () => {
      const id = "0f6c1a3e-2b4d-4c5e-8f9a-1b2c3d4e5f60";
      fetchPostingFromBoard.mockResolvedValue({ ...posting, externalId: id, applyUrl: `https://jobs.eu.lever.co/acme/${id}/apply` });
      const res = await importIt(`https://jobs.eu.lever.co/acme/${id}`);
      expect(res.status).toBe(200);
      const [c] = await tdb.select().from(schema.companies).where(eq(schema.companies.boardToken, "acme"));
      expect(c).toMatchObject({ apiRegion: "eu", apiHost: "api.eu.lever.co", applyHost: "jobs.eu.lever.co", active: false });
    });
  });

  describe("tailor-application worker", () => {
    const run = (applicationId: string) => processTailorApplication({ data: { applicationId } } as never);
    const read = async (id: string) => (await tdb.select().from(schema.applications).where(eq(schema.applications.id, id)))[0]!;

    it("skips tailoring when the draft already has the user's lines, and still fills empty answers", async () => {
      const confirmed = await fact("Built billing", true);
      const userLines: ResumeLine[] = [{ id: "u1", section: "Experience", text: "Built billing", factIds: [confirmed] }];
      const app1 = await draft({ resumeLines: userLines });
      await run(app1.id);
      expect(tailorResume).not.toHaveBeenCalled();
      const after = await read(app1.id);
      expect(after.resumeLines).toEqual(userLines);
      expect(after.answers.map((a) => a.fieldKey)).toContain("email");
    });

    it("before migration 0011: writes the draft, saves no copy, does not fail the job, and leaves the resume alone", async () => {
      const f = await fact("Built billing", true);
      const base = await seedBase(doc(f));
      const app1 = await draft();
      tailorResume.mockResolvedValue({ kept: [{ id: "m1", section: "Experience", text: "Built billing", factIds: [f] }], rejected: [] });
      await expect(run(app1.id)).resolves.toMatchObject({ lines: 1 });
      expect((await read(app1.id)).resumeLines).toEqual([expect.objectContaining({ text: "Built billing", factIds: [f] })]);
      const rows = await tdb.select().from(schema.resumes).where(eq(schema.resumes.userId, me.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: base.id, kind: "base", version: base.version, document: base.document });
      expect(await tdb.select().from(schema.resumeRevisions)).toEqual([]);
    });

    it("never overwrites lines or answers the user saved while the model ran", async () => {
      const confirmed = await fact("Built billing", true);
      const app1 = await draft();
      const userLines: ResumeLine[] = [{ id: "u1", section: "Experience", text: "Mine", factIds: [confirmed] }];
      const userAnswers: ApplicationAnswer[] = [{ fieldKey: "why", label: "Why us?", value: "Mine", source: "user_edit" }];
      tailorResume.mockImplementation(async () => {
        // The web's PATCH lands between the worker's read and its write.
        await tdb.update(schema.applications).set({ resumeLines: userLines, answers: userAnswers }).where(eq(schema.applications.id, app1.id));
        return { kept: [{ id: "m1", section: "Experience", text: "Model", factIds: [confirmed] }], rejected: [] };
      });
      await run(app1.id);
      expect(tailorResume).toHaveBeenCalledTimes(1);
      const after = await read(app1.id);
      expect(after.resumeLines).toEqual(userLines);
      expect(after.answers).toEqual(userAnswers);
    });

    it("writes tailored lines and answers into an untouched draft", async () => {
      const confirmed = await fact("Built billing", true);
      const app1 = await draft();
      const modelLines: ResumeLine[] = [{ id: "m1", section: "Experience", text: "Built billing", factIds: [confirmed] }];
      tailorResume.mockResolvedValue({ kept: modelLines, rejected: [] });
      await run(app1.id);
      const after = await read(app1.id);
      expect(after.resumeLines).toEqual(modelLines);
      expect(after.answers.find((a) => a.fieldKey === "location")?.value).toBe("Austin");
    });
  });
});
