import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, preferencesSchema, type Preferences } from "@auto-career/shared";
import { addChip } from "@/lib/onboarding/flow";
import { EMPTY_PREFERENCES, isDirty, PREF_LIMITS, toDraft } from "@/components/dashboard/preferences/draft";

const base: Preferences = { ...EMPTY_PREFERENCES, roles: ["Software engineer"] };

describe("preference list limits", () => {
  for (const key of ["roles", "locations", "excludedCompanies", "excludedKeywords"] as const) {
    const { max, minLen, maxLen } = PREF_LIMITS[key];
    const ok = (list: string[]) => preferencesSchema.safeParse({ ...base, roles: ["Engineer"], [key]: list }).success;
    it(`${key}: the chip bounds are the schema's`, () => {
      expect(ok(["x".repeat(minLen)])).toBe(true);
      expect(ok(["x".repeat(minLen - 1)])).toBe(false);
      expect(ok(["x".repeat(maxLen)])).toBe(true);
      expect(ok(["x".repeat(maxLen + 1)])).toBe(false);
      expect(ok(Array.from({ length: max }, (_, i) => `item ${i}`))).toBe(true);
      expect(ok(Array.from({ length: max + 1 }, (_, i) => `item ${i}`))).toBe(false);
    });
    it(`${key}: addChip stops at the same bounds`, () => {
      expect(addChip([], "x".repeat(maxLen + 1), max, minLen, maxLen)).toEqual([]);
      expect(addChip(Array.from({ length: max }, (_, i) => `item ${i}`), "one more", max, minLen, maxLen)).toHaveLength(max);
    });
  }
});

describe("unsaved changes", () => {
  it("a fresh draft is clean, and the defaults are untouched", () => {
    expect(isDirty(toDraft(base), toDraft(base))).toBe(false);
    expect(EMPTY_PREFERENCES.remoteOk).toBe(DEFAULT_PREFERENCES.remoteOk);
    expect(EMPTY_PREFERENCES.seniority).toEqual(DEFAULT_PREFERENCES.seniority);
  });
  it("any edit makes it dirty, and undoing it makes it clean again", () => {
    const d = toDraft(base);
    expect(isDirty({ ...d, roles: [...d.roles, "Backend engineer"] }, d)).toBe(true);
    expect(isDirty({ ...d, remoteOk: !d.remoteOk }, d)).toBe(true);
    expect(isDirty({ ...d, salaryFloorUsd: "90000" }, d)).toBe(true);
    expect(isDirty({ ...d, fitThreshold: d.fitThreshold + 1 }, d)).toBe(true);
    expect(isDirty({ ...d, roles: [...d.roles] }, d)).toBe(false);
  });
  it("seniority order does not count", () => {
    const d = toDraft({ ...base, seniority: ["entry", "intern"] });
    expect(isDirty({ ...d, seniority: ["intern", "entry"] }, d)).toBe(false);
  });
});
