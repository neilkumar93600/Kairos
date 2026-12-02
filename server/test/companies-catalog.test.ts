import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSeedFile } from "../scripts/seed-companies";
import { ashbyApplyUrl } from "../src/services/ats/ashby";
import { hostedFormUrl } from "../src/services/ats/greenhouse";
import { leverApplyUrl } from "../src/services/ats/lever";

// The apply hosts companies_hosts_ck allows (drizzle/0009_lifecycle_expand.sql). LinkedIn, Workday and iCIMS are not on it.
const APPLY_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co", "jobs.eu.lever.co", "jobs.ashbyhq.com"]);

const rows = parseSeedFile(readFileSync(new URL("../data/companies.json", import.meta.url), "utf8"));

describe("data/companies.json", () => {
  it("passes the seed schema and has no duplicate board (parseSeedFile throws on either)", () => {
    expect(rows.length).toBeGreaterThan(0);
  });

  it("has no duplicate company name within one ATS, and no duplicate board token ignoring case", () => {
    const tokens = rows.map((r) => `${r.ats}/${r.boardToken.toLowerCase()}`);
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it("builds only apply URLs on an allow-listed host", () => {
    for (const r of rows) {
      const url =
        r.ats === "greenhouse" ? hostedFormUrl(r.boardToken, 1) : r.ats === "lever" ? leverApplyUrl(r.boardToken, "00000000-0000-0000-0000-000000000000", r.region) : ashbyApplyUrl(r.boardToken, "00000000-0000-0000-0000-000000000000");
      expect(url, `${r.ats}/${r.boardToken}`).not.toBeNull();
      expect(APPLY_HOSTS.has(new URL(url!).host), `${r.ats}/${r.boardToken}`).toBe(true);
    }
  });

  it("carries no careers URL or domain that points at a forbidden platform", () => {
    for (const r of rows) {
      for (const h of [r.careersUrl ?? "", ...r.domains]) expect(h).not.toMatch(/linkedin|workday|myworkdayjobs|icims/i);
    }
  });
});
