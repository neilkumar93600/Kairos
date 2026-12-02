import { DEFAULT_PREFERENCES, type Preferences } from "@auto-career/shared";

/** Bounds of the four list fields in preferencesSchema; a test holds them to it. */
export const PREF_LIMITS = {
  roles: { max: 10, minLen: 2, maxLen: 80 },
  locations: { max: 20, minLen: 2, maxLen: 80 },
  excludedCompanies: { max: 200, minLen: 1, maxLen: 120 },
  excludedKeywords: { max: 100, minLen: 1, maxLen: 60 },
} as const;

/** What the form edits: the schema's shape with the salary floor as the text in its box. */
export type Draft = Omit<Preferences, "salaryFloorUsd"> & { salaryFloorUsd: string };

export const EMPTY_PREFERENCES: Preferences = { ...DEFAULT_PREFERENCES, roles: [], workAuthorization: "citizen_or_pr" };

export const toDraft = (p: Preferences): Draft => ({ ...p, salaryFloorUsd: p.salaryFloorUsd == null ? "" : String(p.salaryFloorUsd) });

/** Unsaved changes: any field differs from what was last saved (list order counts, seniority order does not). */
export const isDirty = (a: Draft, b: Draft): boolean =>
  JSON.stringify({ ...a, seniority: [...a.seniority].sort() }) !== JSON.stringify({ ...b, seniority: [...b.seniority].sort() });
