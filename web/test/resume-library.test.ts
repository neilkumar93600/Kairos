import { describe, expect, it } from "vitest";
import type { ResumeSummary } from "@auto-career/shared";
import { ApiError } from "@/lib/api";
import { basesLike, cardActions, copyName, editHref, editedAgo, libraryError, subtitle, tailorHref } from "@/components/resume/library-model";

const summary = (over: Partial<ResumeSummary> = {}): ResumeSummary => ({
  id: "r1",
  name: "Backend",
  kind: "base",
  isDefault: false,
  targetRoles: ["Backend Engineer"],
  resumeProfileId: "p1",
  resumeProfileName: null,
  baseResumeId: null,
  baseName: null,
  jobId: null,
  jobTitle: null,
  company: null,
  stage: null,
  matchScore: null,
  checkScore: null,
  templateId: "kairos-single-v1",
  readOnly: false,
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("library card actions", () => {
  it("a base resume edits by id and can be tailored, downloaded, duplicated and deleted", () => {
    const a = cardActions(summary(), 2);
    expect(a.edit).toEqual({ ok: true, href: "/resume?id=r1" });
    expect(a.tailor).toEqual({ ok: true });
    expect(a.download.ok && a.duplicate.ok && a.remove.ok).toBe(true);
  });

  it("the default base cannot be deleted, and says why", () => {
    const a = cardActions(summary({ isDefault: true }), 3);
    expect(a.remove.ok).toBe(false);
    expect(!a.remove.ok && a.remove.reason).toMatch(/default/);
  });

  it("the last base in a profile cannot be deleted", () => {
    const a = cardActions(summary(), 1);
    expect(!a.remove.ok && a.remove.reason).toMatch(/at least one base/);
  });

  it("a tailored copy edits through its job, cannot be re-tailored, and can be deleted", () => {
    const a = cardActions(summary({ kind: "tailored", jobId: "job 1", isDefault: false }), 1);
    expect(a.edit).toEqual({ ok: true, href: "/resume?job=job%201" });
    expect(a.tailor).toBeNull();
    expect(a.remove.ok).toBe(true);
  });

  it("a sent copy is read-only: no edit, but download and duplicate stay", () => {
    const a = cardActions(summary({ kind: "tailored", jobId: "j1", readOnly: true }), 1);
    expect(a.edit.ok).toBe(false);
    expect(!a.edit.ok && a.edit.reason).toMatch(/Duplicate it/);
    expect(a.download.ok && a.duplicate.ok).toBe(true);
  });

  it("counts bases per profile only", () => {
    const rows = [summary(), summary({ id: "r2" }), summary({ id: "r3", resumeProfileId: "p2" }), summary({ id: "t1", kind: "tailored" })];
    expect(basesLike(rows, rows[0])).toBe(2);
    expect(basesLike(rows, rows[2])).toBe(1);
  });
});

describe("library helpers", () => {
  it("names a duplicate inside the 80-character limit", () => {
    expect(copyName("Backend")).toBe("Copy of Backend");
    expect(copyName("x".repeat(90)).length).toBeLessThanOrEqual(80);
  });

  it("edit and tailor links escape ids and carry the base", () => {
    expect(editHref({ id: "a/b", kind: "base", jobId: null })).toBe("/resume?id=a%2Fb");
    expect(editHref({ id: "t", kind: "tailored", jobId: null })).toBe("/resume?id=t");
    expect(tailorHref("j&1", "r 1")).toBe("/resume?job=j%261&base=r%201");
    expect(tailorHref("j1", null)).toBe("/resume?job=j1");
  });

  it("the second line names the target role or the job", () => {
    expect(subtitle(summary())).toBe("Backend Engineer");
    expect(subtitle(summary({ targetRoles: [] }))).toBe("No target role yet");
    expect(subtitle(summary({ kind: "tailored", jobTitle: "Data Engineer", company: "Company 7" }))).toBe("Data Engineer at Company 7");
    expect(subtitle(summary({ kind: "tailored", name: "Data Engineer at Company 7", jobTitle: "Data Engineer", company: "Company 7", baseName: "Backend" }))).toBe("From Backend");
  });

  it("says when it was last edited in words", () => {
    const now = Date.parse("2026-12-04T00:00:00.000Z");
    expect(editedAgo("2026-12-01T00:00:00.000Z", now)).toBe("Edited 3 days ago");
    expect(editedAgo("2026-12-03T23:59:30.000Z", now)).toBe("Edited just now");
  });

  it("keeps the server's sentence for a refused action, plain words otherwise", () => {
    expect(libraryError(new ApiError(409, "is_default", "Make another resume the default before deleting this one."))).toMatch(/default/);
    expect(libraryError(new ApiError(409, "limit_reached", "You can keep up to 10 base resumes per profile."))).toMatch(/10 base/);
    expect(libraryError(new Error("x"))).toMatch(/try again/);
  });
});
