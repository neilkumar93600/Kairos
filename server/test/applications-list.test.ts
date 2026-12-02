import { describe, expect, it } from "vitest";
import { toListRow } from "../src/routes/applications";

const base = { id: "a", cursorTs: "t", job: {}, company: {} };

describe("applications list row fit", () => {
  it("is null without a match or without a score", () => {
    expect(toListRow({ ...base, matchScore: null, matchReasons: null }).fit).toBeNull();
    expect(toListRow({ ...base, matchScore: null, matchReasons: ["x"] }).fit).toBeNull();
  });
  it("carries score and reasons, and drops the cursor and raw match columns", () => {
    const row = toListRow({ ...base, matchScore: 82, matchReasons: ["Python", "Remote"] });
    expect(row.fit).toEqual({ score: 82, reasons: ["Python", "Remote"] });
    expect(Object.keys(row).sort()).toEqual(["company", "fit", "id", "job"]);
  });
});
