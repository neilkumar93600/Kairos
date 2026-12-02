import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resumeDetailSchema, type ResumeDetail, type ResumeInput } from "@auto-career/shared";
import type { Db } from "../src/db/client";
import type { SessionUser } from "../src/lib/auth";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * T-017.3 (founder, 2026-12-02: "I uploaded my resume but the resume page shows nothing"): the default base was built
 * once while 3 facts were confirmed and never followed the other 29. A base nobody edited now follows the confirmed
 * facts; an edited one is left as it is and offers the facts confirmed since as an append. Only confirmed facts, only
 * the caller's (INV-2, INV-11).
 */
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("refresh");

const { createApp } = await import("../src/app");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");

const appFor = (user: SessionUser) =>
  createApp({ auth: { handler: async () => new Response(null), getSession: async () => ({ user, sessionId: "s", createdAt: new Date() }) }, corsOrigins: [], healthChecks: {} });

const texts = (doc: ResumeInput) => doc.sections.flatMap((s) => s.entries.flatMap((e) => [e.heading, ...e.lines.map((l) => l.text)])).filter(Boolean);
const cited = (doc: ResumeInput) => doc.sections.flatMap((s) => s.entries.flatMap((e) => [...(e.headingFactId ? [e.headingFactId] : []), ...e.lines.flatMap((l) => l.factIds)]));

describe.skipIf(!hasTestDb)("the base resume follows confirmed facts (T-017.3)", () => {
  let tdb: Db;
  let me: SessionUser;
  let app: ReturnType<typeof createApp>;
  let profileId: string;
  let baseId: string;

  beforeAll(async () => {
    tdb = await testDb("refresh");
  });
  afterAll(async () => {
    if (tdb) await resetDb(tdb);
    await closeDb();
    await closeTestDbs();
  });

  const user = async () => {
    const id = await seedUser(tdb);
    await tdb.insert(schema.profiles).values({ userId: id, forwardingAddress: `u-${id}@replies.test` });
    return { id, email: `${id}@test.local`, name: "Sample Applicant", emailVerified: true } satisfies SessionUser;
  };
  const fact = async (userId: string, kind: "skill" | "project" | "role", text: string, confirmed: boolean, resumeProfileId: string | null = profileId) =>
    (await tdb.insert(schema.facts).values({ userId, resumeProfileId, kind, text, sourceSpan: text, confirmed }).returning())[0]!;
  const read = async (path = `/api/resumes/${baseId}`): Promise<ResumeDetail> => {
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    return resumeDetailSchema.parse(res.body.resume);
  };
  const confirm = async (ids: string[]) => expect((await request(app).post("/api/profile/facts/confirm").send({ ids })).status).toBe(200);

  beforeEach(async () => {
    await resetDb(tdb);
    me = await user();
    app = appFor(me);
    // The founder's state: the default base is built before the upload's facts are confirmed.
    baseId = (await request(app).get("/api/resumes")).body.resumes[0].id;
    const [row] = await tdb.select({ profileId: schema.resumes.resumeProfileId }).from(schema.resumes).where(eq(schema.resumes.id, baseId));
    profileId = row!.profileId!;
  });

  it("an unedited base picks up facts once they are confirmed, and never an unconfirmed one", async () => {
    const sql = await fact(me.id, "skill", "SQL", false);
    const app1 = await fact(me.id, "project", "Built a carrier scorecard app", false);
    const waiting = await fact(me.id, "skill", "Tableau", false);
    expect(texts(await read())).toEqual([]);

    await confirm([sql.id, app1.id]);
    const doc = await read();
    expect(texts(doc)).toEqual(expect.arrayContaining(["SQL", "Built a carrier scorecard app"]));
    expect(texts(doc)).not.toContain("Tableau");
    expect(new Set(cited(doc))).toEqual(new Set([sql.id, app1.id]));
    // The legacy alias and the library list read the same rebuilt row; reading again changes nothing.
    expect(texts(await read("/api/resume"))).toEqual(texts(doc));
    const [{ version }] = (await tdb.select({ version: schema.resumes.version }).from(schema.resumes).where(eq(schema.resumes.id, baseId))) as [{ version: number }];
    await read();
    const [after] = await tdb.select({ version: schema.resumes.version }).from(schema.resumes).where(eq(schema.resumes.id, baseId));
    expect(after!.version).toBe(version);
    // Nothing new to add: the rebuild already placed every confirmed fact.
    expect((await request(app).get(`/api/resumes/${baseId}/new-facts`)).body).toEqual({ factIds: [] });
    expect(waiting.confirmed).toBe(false);
  });

  it("an edited base is left as the user has it; Add appends the facts confirmed since, keeping the edit", async () => {
    const early = await fact(me.id, "skill", "SQL", false);
    await confirm([early.id]);
    const doc = await read();
    // The user's edit: Projects hidden, so the sections are no longer what the facts alone make.
    const edited: ResumeInput = { ...doc, sections: doc.sections.map((s) => (s.kind === "projects" ? { ...s, hidden: true } : s)) };
    expect((await request(app).put(`/api/resumes/${baseId}`).send(edited)).status).toBe(200);

    const later = await fact(me.id, "project", "Built a carrier scorecard app", false);
    await confirm([later.id]);
    expect((await read()).sections).toEqual(edited.sections);
    expect((await request(app).get(`/api/resumes/${baseId}/new-facts`)).body).toEqual({ factIds: [later.id] });

    const added = await request(app).post(`/api/resumes/${baseId}/new-facts`);
    expect(added.status).toBe(200);
    const out = resumeDetailSchema.parse(added.body.resume);
    const projects = out.sections.find((s) => s.kind === "projects")!;
    expect(projects.hidden).toBe(true);
    expect(projects.entries.map((e) => e.heading)).toEqual(["Built a carrier scorecard app"]);
    expect(texts(out)).toContain("SQL");
    expect((await request(app).get(`/api/resumes/${baseId}/new-facts`)).body).toEqual({ factIds: [] });
    const reasons = (await request(app).get(`/api/resumes/${baseId}/revisions`)).body.revisions.map((r: { reason: string }) => r.reason);
    // The edits within 10 minutes of the refill fold into its snapshot (snapshot_resume's coalescing), which holds the state before both.
    expect(reasons).toEqual(["named"]);
  });

  it("does not offer a fact confirmed before the resume was made that the user took off it", async () => {
    await resetDb(tdb);
    me = await user();
    app = appFor(me);
    // The fact is confirmed first (no profile: typed), then the base is built with it.
    const early = await fact(me.id, "skill", "SQL", true, null);
    await fact(me.id, "project", "Built a carrier scorecard app", true, null);
    baseId = (await request(app).get("/api/resumes")).body.resumes[0].id;
    const doc = await read();
    expect(texts(doc)).toContain("SQL");
    const edited: ResumeInput = { ...doc, sections: doc.sections.map((s) => (s.kind === "skills" ? { ...s, entries: [] } : s)) };
    expect((await request(app).put(`/api/resumes/${baseId}`).send(edited)).status).toBe(200);
    expect(texts(await read())).toEqual(["Built a carrier scorecard app"]);
    expect((await request(app).get(`/api/resumes/${baseId}/new-facts`)).body).toEqual({ factIds: [] });
    expect(early.confirmed).toBe(true);
  });

  it("the founder's case: an empty base with history (an AI review, an edit) is refilled on load once facts are confirmed", async () => {
    const facts = [await fact(me.id, "skill", "SQL", false), await fact(me.id, "project", "Built a carrier scorecard app", false)];
    const doc = await read();
    // History on the empty resume: a design change saved (an edit revision) and a before_ai snapshot.
    expect((await request(app).put(`/api/resumes/${baseId}`).send({ ...doc, density: "compact" })).status).toBe(200);
    const { snapshotBeforeAi } = await import("../src/services/resume-library");
    await snapshotBeforeAi(me.id, baseId);
    await confirm(facts.map((f) => f.id));
    const out = await read();
    expect(texts(out)).toEqual(expect.arrayContaining(["SQL", "Built a carrier scorecard app"]));
    expect(out.density).toBe("compact");
  });

  it("each refill is a named system revision History can undo; a read with nothing to refill writes none (CEO S2)", async () => {
    const revisions = async () =>
      (await tdb.select().from(schema.resumeRevisions).where(eq(schema.resumeRevisions.resumeId, baseId))).map((r) => ({ id: r.id, name: r.name, createdBy: r.createdBy, document: r.document }));
    const sql1 = await fact(me.id, "skill", "SQL", false);
    await read();
    expect(await revisions()).toEqual([]);

    await confirm([sql1.id]);
    expect(texts(await read())).toEqual(["SQL"]);
    const [snap] = await revisions();
    expect(snap).toMatchObject({ name: "Before Kairos added your confirmed facts", createdBy: "system" });
    expect(texts(snap!.document as ResumeInput)).toEqual([]);
    await read();
    await read("/api/resume");
    expect(await revisions()).toHaveLength(1);

    // Still unedited (only system revisions): it keeps following the facts, one revision per refill.
    const app1 = await fact(me.id, "project", "Built a carrier scorecard app", false);
    await confirm([app1.id]);
    expect(texts(await read())).toEqual(expect.arrayContaining(["SQL", "Built a carrier scorecard app"]));
    expect(await revisions()).toHaveLength(2);

    // Undo from History: restore the first snapshot. The empty resume stays empty on later reads, and a fact confirmed
    // after that is offered through Add instead of refilling.
    expect((await request(app).post(`/api/resumes/${baseId}/revisions/${snap!.id}/restore`)).status).toBe(200);
    expect(texts(await read())).toEqual([]);
    const late = await fact(me.id, "skill", "Python", false);
    await confirm([late.id]);
    expect(texts(await read())).toEqual([]);
    const offered = (await request(app).get(`/api/resumes/${baseId}/new-facts`)).body.factIds as string[];
    expect(offered).toEqual(expect.arrayContaining([late.id, sql1.id, app1.id]));
  });

  describe("after a refill, a save within 10 minutes still counts as the user's (appsec M2)", () => {
    const refilled = async () => {
      const [sqlFact, excel] = [await fact(me.id, "skill", "SQL", false), await fact(me.id, "skill", "Excel", false)];
      await confirm([sqlFact.id, excel.id]);
      const doc = await read();
      expect(texts(doc)).toEqual(["SQL", "Excel"]);
      return doc;
    };
    const withoutSkills = (doc: ResumeInput, keep: (text: string) => boolean): ResumeInput => ({
      ...doc,
      sections: doc.sections.map((s) => (s.kind === "skills" ? { ...s, entries: s.entries.map((e) => ({ ...e, lines: e.lines.filter((l) => keep(l.text)) })) } : s)),
    });

    it("a deleted line stays gone on the next read", async () => {
      const doc = await refilled();
      expect((await request(app).put(`/api/resumes/${baseId}`).send(withoutSkills(doc, (t) => t !== "Excel"))).status).toBe(200);
      // snapshot_resume folded that save into the refill's snapshot: no user revision exists, the row's updated_at says it.
      const users = await tdb.select().from(schema.resumeRevisions).where(eq(schema.resumeRevisions.createdBy, "user"));
      expect(users).toEqual([]);
      expect(texts(await read())).toEqual(["SQL"]);
      expect(texts(await read("/api/resume"))).toEqual(["SQL"]);
    });

    it("a resume emptied of every line stays empty on the next read", async () => {
      const doc = await refilled();
      const empty: ResumeInput = { ...doc, sections: doc.sections.map((s) => ({ ...s, entries: [] })) };
      expect((await request(app).put(`/api/resumes/${baseId}`).send(empty)).status).toBe(200);
      expect(texts(await read())).toEqual([]);
      expect(texts(await read("/api/resume"))).toEqual([]);
    });

    it("with no user action since, a newly confirmed fact still refills", async () => {
      await refilled();
      const python = await fact(me.id, "skill", "Python", false);
      await confirm([python.id]);
      expect(texts(await read())).toEqual(["SQL", "Excel", "Python"]);
    });
  });

  it("never places another user's facts, and another user's resume is a 404 (INV-11)", async () => {
    const other = await user();
    // Another user's confirmed facts: typed ones (no profile, which citable also reads) and on their own profile. A fact
    // of theirs on this user's profile id is refused by the database (facts_owner_profile).
    await request(appFor(other)).get("/api/resumes");
    const [theirs] = await tdb.select({ id: schema.resumeProfiles.id }).from(schema.resumeProfiles).where(eq(schema.resumeProfiles.userId, other.id));
    await fact(other.id, "skill", "Other user skill", true, theirs!.id);
    await fact(other.id, "project", "Other user project", true, null);
    await expect(fact(other.id, "skill", "Cross-wired", true, profileId)).rejects.toMatchObject({ cause: { code: "23514" } });
    const mine = await fact(me.id, "skill", "SQL", false);
    await confirm([mine.id]);
    const doc = await read();
    expect(texts(doc)).toEqual(["SQL"]);
    expect((await request(app).get(`/api/resumes/${baseId}/new-facts`)).body).toEqual({ factIds: [] });
    const otherApp = appFor(other);
    expect((await request(otherApp).get(`/api/resumes/${baseId}/new-facts`)).status).toBe(404);
    expect((await request(otherApp).post(`/api/resumes/${baseId}/new-facts`)).status).toBe(404);
    expect((await request(otherApp).get(`/api/resumes/${baseId}`)).status).toBe(404);
  });
});
