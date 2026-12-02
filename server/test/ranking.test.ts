import type { Preferences } from "@auto-career/shared";
import { describe, expect, it } from "vitest";
import { computeJobFit, prepareFacts } from "../src/services/job-fit";
import type { JobCandidate } from "../src/services/prefilter";
import { RANK_KEEP, rankJobs, type ConfirmedFact } from "../src/services/ranking";

/** services/ranking.ts, the pure step (T-017.2): the gate, the evidence order, the cut and the time it takes. */

const PREFS: Preferences = {
  roles: ["software engineer"],
  seniority: ["mid"],
  locations: [],
  remoteOk: true,
  workAuthorization: "citizen_or_pr",
  salaryFloorUsd: null,
  excludedCompanies: [],
  excludedKeywords: [],
  fitThreshold: 75,
  maxApplicationsPerCompanyPer30Days: 3,
};

let n = 0;
const job = (descriptionText: string, over: Partial<JobCandidate> = {}): JobCandidate => {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    companyId: "c1",
    companyName: "Acme",
    title: "Software Engineer",
    location: "Remote",
    remote: true,
    descriptionText,
    salaryMaxUsd: null,
    visibleAt: 1_000_000 + n,
    ...over,
  };
};
const fact = (id: string, text: string): ConfirmedFact => ({ id, kind: "skill", text, confirmed: true });
const FACTS = [fact("f1", "Built REST APIs in TypeScript and Node.js"), fact("f2", "Ran PostgreSQL in production")];

describe("rankJobs", () => {
  it("orders by evidence the confirmed facts give, so a posting judged on its title alone does not top the list", async () => {
    // No requirements and no known skill: F1 judges title and seniority only, and reads 100.
    const titleOnly = job("We are a friendly team. Apply today.", { title: "Software Engineer, Mid-level" });
    const covered = job("Requirements:\n- TypeScript and Node.js services\n- PostgreSQL in production\n- Kubernetes operators");
    const thin = job("Requirements:\n- Kubernetes operators\n- Terraform at scale\n- TypeScript");
    const { jobs, passing } = await rankJobs([titleOnly, thin, covered], FACTS, PREFS, new Map());
    expect(passing).toBe(3);
    expect(jobs.map((j) => j.id)).toEqual([covered.id, thin.id, titleOnly.id]);
    expect(jobs[2]).toMatchObject({ f1: 100, covered: 0, total: 0 });
    expect(jobs[0]!.covered).toBeGreaterThan(0);
    expect(jobs[0]!.covered).toBeLessThanOrEqual(jobs[0]!.total);
  });

  it("breaks an evidence tie by F1, then the newest, then the id", async () => {
    const same = "Requirements:\n- TypeScript services";
    const older = job(same, { visibleAt: 10 });
    const newer = job(same, { visibleAt: 20 });
    const seniorTitle = job(same, { title: "Senior Software Engineer", visibleAt: 30 }); // one level off: lower F1
    const twinA = job(same, { id: "00000000-0000-4000-8000-00000000000a", visibleAt: 5 });
    const twinB = job(same, { id: "00000000-0000-4000-8000-00000000000b", visibleAt: 5 });
    const { jobs } = await rankJobs([twinB, older, seniorTitle, twinA, newer], FACTS, PREFS, new Map());
    expect(jobs.map((j) => j.id)).toEqual([newer.id, older.id, twinA.id, twinB.id, seniorTitle.id]);
  });

  it("drops what fails the hard filters, the per-company limit included, and keeps at most RANK_KEEP", async () => {
    const accountant = job("Requirements:\n- TypeScript", { title: "Senior Staff Accountant" });
    const capped = job("Requirements:\n- TypeScript", { companyId: "full" });
    const kept = job("Requirements:\n- TypeScript");
    expect((await rankJobs([accountant, capped, kept], FACTS, PREFS, new Map([["full", 3]]))).jobs.map((j) => j.id)).toEqual([kept.id]);

    const many = Array.from({ length: RANK_KEEP + 5 }, () => job("Requirements:\n- TypeScript"));
    const out = await rankJobs(many, FACTS, PREFS, new Map());
    expect(out.passing).toBe(RANK_KEEP + 5);
    expect(out.jobs).toHaveLength(RANK_KEEP);
  });

  it("counts only confirmed facts", async () => {
    const posting = job("Requirements:\n- PostgreSQL in production");
    const unconfirmed = [{ ...fact("u1", "Ran PostgreSQL in production"), confirmed: false }];
    expect((await rankJobs([posting], unconfirmed, PREFS, new Map())).jobs[0]).toMatchObject({ covered: 0 });
  });

  it("prepared facts give computeJobFit the same answer", () => {
    const input = { job: { id: "j", title: "Software Engineer", companyName: "Acme", descriptionText: "Requirements:\n- TypeScript APIs\n- PostgreSQL" }, facts: FACTS, resumeText: "", preferences: PREFS };
    expect(computeJobFit(input, prepareFacts(FACTS))).toEqual(computeJobFit(input));
  });

  it("ranks 2,000 postings against 60 facts inside the time budget", async () => {
    const skills = ["TypeScript", "Node.js", "PostgreSQL", "React", "Python", "Kubernetes", "AWS", "Docker", "GraphQL", "Redis", "Go", "Terraform"];
    const facts60 = Array.from({ length: 60 }, (_, i) => fact(`f${i}`, `Delivered ${skills[i % skills.length]} work for project ${i}, with ${skills[(i + 3) % skills.length]} and testing`));
    const description = (i: number) =>
      [
        "About the role",
        "You will build and run services for our customers.",
        "Requirements:",
        ...Array.from({ length: 8 }, (_, k) => `- ${3 + (k % 4)}+ years of experience with ${skills[(i + k) % skills.length]} in production`),
        "Nice to have:",
        `- ${skills[(i + 9) % skills.length]} at scale`,
        "Benefits",
        "- Health, dental and a learning budget.",
      ].join("\n");
    const postings = Array.from({ length: 2000 }, (_, i) => job(description(i)));
    const started = performance.now();
    const out = await rankJobs(postings, facts60, PREFS, new Map());
    const ms = Math.round(performance.now() - started);
    console.info(`rankJobs: 2,000 postings x 60 facts in ${ms} ms`);
    expect(out.jobs).toHaveLength(RANK_KEEP);
    // About 1 s here (2026-12-02, a laptop); 5x headroom for CI. A full read of 5,000 postings is 2.5x this.
    expect(ms).toBeLessThan(5_000);
  });
});

describe("the ranked pick's limits (jobs/score-matches.ts)", async () => {
  const { FAN_OUT_PLANS, pickLimit } = await import("../src/jobs/score-matches");
  const { dailyScoringCap } = await import("../src/services/prefilter");

  it("fans new postings out to the plans with a cadence of 15 minutes or less in plans.ts: Pro and Max", () => {
    expect([...FAN_OUT_PLANS].sort()).toEqual(["max", "pro"]);
  });

  it("a backfill takes all that today's cap has left; the daily pick of Pro and Max at most half the cap", () => {
    const free = dailyScoringCap("free");
    expect(pickLimit("free", 0, "backfill")).toBe(free);
    expect(pickLimit("free", 0, "rebalance")).toBe(free);
    expect(pickLimit("free", free - 3, "rebalance")).toBe(3);
    expect(pickLimit("free", free + 5, "backfill")).toBe(0);
    const pro = dailyScoringCap("pro");
    expect(pickLimit("pro", 0, "rebalance")).toBe(Math.ceil(pro / 2));
    expect(pickLimit("pro", pro - 2, "rebalance")).toBe(2);
    expect(pickLimit("pro", 0, "backfill")).toBe(pro);
  });
});
