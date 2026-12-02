import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedCompanies, type SeedRow } from "../scripts/seed-companies";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import { resetFlagCache } from "../src/lib/flags";
import { closeTestDbs, hasTestDb, resetDb, testDb } from "./helpers/test-db";

/** The seed against Postgres (database-v10): idempotent, and an activation it makes is audited like the admin route's. */

const row = (boardToken: string, over: Partial<SeedRow> = {}): SeedRow => ({ ats: "greenhouse", boardToken, name: boardToken, region: "us", careersUrl: null, domains: [], priority: false, ...over });

describe.skipIf(!hasTestDb)("seedCompanies against Postgres", () => {
  let db: Db;

  beforeAll(async () => {
    db = await testDb("seed_companies");
  });
  beforeEach(async () => {
    await resetDb(db);
    resetFlagCache();
  });
  afterAll(closeTestDbs);

  const company = async (boardToken: string) => (await db.select().from(schema.companies).where(eq(schema.companies.boardToken, boardToken)))[0]!;

  it("inserts active seed companies, with first polls spread, and writes no audit row", async () => {
    const before = Date.now();
    expect(await seedCompanies(db, [row("a"), row("b", { ats: "lever", region: "eu", domains: ["b.example"] })], () => 1)).toMatchObject({ written: 2, inserted: 2, blocked: [] });
    expect(await company("a")).toMatchObject({ active: true, discoveredBy: "seed", inactiveReason: null });
    expect(await company("b")).toMatchObject({ apiRegion: "eu", apiHost: "api.eu.lever.co", domains: ["b.example"] });
    expect((await company("a")).nextPollAt.getTime()).toBeGreaterThan(before + 29 * 60_000);
    expect(await db.select().from(schema.opsAudit)).toEqual([]);
  });

  it("activates a board waiting as import_pending, audited as system:seed, and forgets its ETag", async () => {
    await db.insert(schema.companies).values({ name: "Pasted", ats: "greenhouse", boardToken: "pasted", active: false, inactiveReason: "import_pending", discoveredBy: "import", etag: 'W/"close-only"' });
    await db.insert(schema.companies).values({ name: "Other", ats: "greenhouse", boardToken: "not-on-the-list", active: false, inactiveReason: "import_pending", discoveredBy: "import" });
    await seedCompanies(db, [row("pasted")]);
    const c = await company("pasted");
    expect(c).toMatchObject({ active: true, inactiveReason: null, discoveredBy: "seed", etag: null });
    expect(await db.select().from(schema.opsAudit)).toMatchObject([
      { actor: "system:seed", action: "company_activate", target: `company:${c.id}`, before: { active: false, inactiveReason: "import_pending" }, after: { active: true, inactiveReason: null } },
    ]);
    expect(await company("not-on-the-list")).toMatchObject({ active: false, inactiveReason: "import_pending" });
  });

  it("leaves a company the owner stopped, or that 404'd, inactive, and a rerun changes nothing twice", async () => {
    await db.insert(schema.companies).values({ name: "Stopped", ats: "greenhouse", boardToken: "stopped", active: false, inactiveReason: "owner" });
    await db.insert(schema.companies).values({ name: "Gone", ats: "greenhouse", boardToken: "gone", active: false, inactiveReason: "board_not_found" });
    await db.insert(schema.companies).values({ name: "Pasted", ats: "greenhouse", boardToken: "pasted", active: false, inactiveReason: "import_pending", discoveredBy: "import" });
    const rows = [row("stopped"), row("gone"), row("pasted")];
    await seedCompanies(db, rows);
    await seedCompanies(db, rows);
    expect(await company("stopped")).toMatchObject({ active: false, inactiveReason: "owner" });
    expect(await company("gone")).toMatchObject({ active: false, inactiveReason: "board_not_found" });
    expect(await db.select().from(schema.opsAudit)).toHaveLength(1);
  });

  // T-007.6: seeding the 386-board catalog is safe to rerun, can be rehearsed, and never brings back a taken-down board.
  it("a rerun inserts nothing and moves no first poll", async () => {
    const rows = [row("a"), row("b"), row("c", { ats: "ashby" })];
    expect(await seedCompanies(db, rows)).toMatchObject({ written: 3, inserted: 3 });
    const polls = (await db.select().from(schema.companies)).map((c) => [c.boardToken, c.nextPollAt.getTime()]).sort();
    expect(await seedCompanies(db, rows)).toMatchObject({ written: 3, inserted: 0 });
    expect((await db.select().from(schema.companies)).map((c) => [c.boardToken, c.nextPollAt.getTime()]).sort()).toEqual(polls);
  });

  it("--dry-run reports exactly what a run would write, and keeps nothing", async () => {
    await db.insert(schema.companies).values({ name: "Pasted", ats: "greenhouse", boardToken: "pasted", active: false, inactiveReason: "import_pending", discoveredBy: "import" });
    const rows = [row("pasted"), row("new-one")];
    expect(await seedCompanies(db, rows, Math.random, { dryRun: true })).toEqual({ written: 2, inserted: 1, blocked: [], dryRun: true });
    expect(await db.select().from(schema.companies)).toHaveLength(1);
    expect(await company("pasted")).toMatchObject({ active: false, inactiveReason: "import_pending" });
    expect(await db.select().from(schema.opsAudit)).toEqual([]);
    expect(await seedCompanies(db, rows)).toEqual({ written: 2, inserted: 1, blocked: [], dryRun: false });
  });

  it("skips blocklisted boards, by token without case and by employer domain, and leaves a blocked pasted board waiting", async () => {
    await db.insert(schema.companies).values({ name: "Pasted", ats: "greenhouse", boardToken: "pasted", active: false, inactiveReason: "import_pending", discoveredBy: "import" });
    await db.insert(schema.opsFlags).values([
      { key: "block_board:greenhouse:Pasted", value: true, updatedBy: "system:test" },
      { key: "block_board:lever:spacex", value: true, updatedBy: "system:test" },
      { key: "block_domain:acme.example", value: true, updatedBy: "system:test" },
    ]);
    const report = await seedCompanies(db, [row("pasted"), row("spacex"), row("acme", { domains: ["careers.acme.example"] }), row("fine")]);
    expect(report).toMatchObject({ written: 2, inserted: 2, blocked: ["greenhouse/pasted", "greenhouse/acme"] });
    expect(await company("pasted")).toMatchObject({ active: false, inactiveReason: "import_pending" });
    expect((await db.select().from(schema.companies)).map((c) => c.boardToken).sort()).toEqual(["fine", "pasted", "spacex"]);
    expect(await db.select().from(schema.opsAudit)).toEqual([]);
  });

  it("ops_flags_key_ck (migration 0033) takes the blocklist keys and nothing like them", async () => {
    for (const key of ["block_board:workday:acme", "block_domain:Acme.example", "block_board:greenhouse:../x"]) {
      await expect(db.insert(schema.opsFlags).values({ key, value: true, updatedBy: "system:test" }), key).rejects.toThrow();
    }
  });

  it("writes nothing when any row fails", async () => {
    await db.insert(schema.companies).values({ name: "Pasted", ats: "greenhouse", boardToken: "pasted", active: false, inactiveReason: "import_pending", discoveredBy: "import" });
    // A name companies_name_ck refuses, past the file's own validation.
    await expect(seedCompanies(db, [row("pasted"), row(randomUUID(), { name: "x".repeat(201) })])).rejects.toThrow();
    expect(await company("pasted")).toMatchObject({ active: false, inactiveReason: "import_pending" });
    expect(await db.select().from(schema.opsAudit)).toEqual([]);
  });
});
