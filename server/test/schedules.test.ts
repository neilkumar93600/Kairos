import { describe, expect, it } from "vitest";
import { processMaintenance, SCHEDULES } from "../src/jobs/schedules";

// WP-09: every repeatable job is one entry of SCHEDULES, upserted by the worker at boot. The cadences are what the
// acceptance times rest on, so they are pinned here.
const byId = Object.fromEntries(SCHEDULES.map((s) => [s.id, s]));

describe("job schedules", () => {
  it("ids are unique, and every maintenance scheduler names a task", () => {
    expect(new Set(SCHEDULES.map((s) => s.id)).size).toBe(SCHEDULES.length);
    for (const s of SCHEDULES) expect(s.queue === "maintenance", s.id).toBe(Boolean(s.run));
  });

  it("keeps the schedulers that predate the list, by id and cadence", () => {
    expect(byId["schedule-board-polls"]).toMatchObject({ queue: "poll-boards", repeat: { every: 60_000 } });
    expect(byId["cost-rollup"]).toMatchObject({ queue: "cost-rollup", repeat: { every: 60_000 } });
    expect(byId["ledger-watch"]).toMatchObject({ queue: "ledger-watch", repeat: { every: 15 * 60_000 } });
  });

  it("llm_calls partitions are kept daily at 03:00 UTC (ensure, default check, drop)", () => {
    expect(byId["llm-partitions"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "0 3 * * *", tz: "UTC" } });
  });

  it("a dead applier's claim is settled within 10.5 minutes, a lost cloud job re-added within 3", () => {
    expect(byId["sweep-submitting"]).toMatchObject({ queue: "maintenance", repeat: { every: 30_000 } });
    expect(byId["reconcile-apply"]).toMatchObject({ queue: "maintenance", repeat: { every: 60_000 } });
  });

  it("drafts and mail whose job Redis lost are redriven every 5 minutes", () => {
    expect(byId["redrive-drafts"]).toMatchObject({ queue: "maintenance", repeat: { every: 5 * 60_000 } });
    expect(byId["redrive-inbox"]).toMatchObject({ queue: "maintenance", repeat: { every: 5 * 60_000 } });
  });

  it("a sign-up whose hook failed is finished within 2 minutes", () => {
    expect(byId["bootstrap-users"]).toMatchObject({ queue: "maintenance", repeat: { every: 60_000 } });
  });

  it("the auth sweep runs daily at 03:30 UTC", () => {
    expect(byId["auth-sweep"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "30 3 * * *", tz: "UTC" } });
  });

  it("the money journal runs at second 15 of every minute, its reconcile hourly (WP-13)", () => {
    expect(byId["money-journal"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "15 * * * * *", tz: "UTC" } });
    expect(byId["journal-reconcile"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "40 * * * *", tz: "UTC" } });
  });

  it("backup age and manifest warnings are checked hourly (WP-13)", () => {
    expect(byId["backup-check"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "20 * * * *", tz: "UTC" } });
  });

  it("queue gauges every minute, alerts every 5, invariants hourly and nightly (WP-27)", () => {
    expect(byId["metrics-sample"]).toMatchObject({ queue: "maintenance", repeat: { every: 60_000 } });
    expect(byId["alerts"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "*/5 * * * *", tz: "UTC" } });
    expect(byId["invariants-hourly"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "5 * * * *", tz: "UTC" } });
    expect(byId["invariants-nightly"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "45 3 * * *", tz: "UTC" } });
  });

  it("due offer pauses are applied every 15 minutes (WP-33)", () => {
    expect(byId["offer-pause-apply"]).toMatchObject({ queue: "maintenance", repeat: { every: 15 * 60_000 } });
  });

  it("queues the nightly rank at 00:10 UTC (T-017.2)", () => {
    expect(byId["rank-users"]).toMatchObject({ queue: "maintenance", repeat: { pattern: "10 0 * * *", tz: "UTC" } });
  });

  it("an unknown maintenance job fails instead of passing silently", async () => {
    await expect(processMaintenance({ name: "nope" } as never)).rejects.toThrow(/nope/);
  });
});
