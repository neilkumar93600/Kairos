import { describe, expect, it } from "vitest";
import { importFailure, MAX_BYTES, phaseLabel, refuseFile } from "@/lib/onboarding/upload-phase";

describe("phaseLabel", () => {
  it("shows the server's progress words", () => {
    expect(phaseLabel("Finding your roles", 3)).toBe("Finding your roles");
  });

  it("falls back to reading when the server sends none", () => {
    expect(phaseLabel(null, 0)).toBe("Reading your resume");
  });

  it("says it is slow after 40 polls", () => {
    expect(phaseLabel("Finding your roles", 40)).toBe("Finding your roles");
    expect(phaseLabel("Finding your roles", 41).startsWith("This is taking longer")).toBe(true);
  });
});

describe("refuseFile", () => {
  it("takes a PDF or DOCX by extension or type, up to the server's limit", () => {
    expect(refuseFile({ name: "cv.PDF", type: "", size: MAX_BYTES })).toBeNull();
    expect(refuseFile({ name: "cv", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 10 })).toBeNull();
  });
  it("refuses other types and files over the limit", () => {
    expect(refuseFile({ name: "cv.png", type: "image/png", size: 10 })).toMatch(/PDF or DOCX/);
    expect(refuseFile({ name: "cv.pdf", type: "application/pdf", size: MAX_BYTES + 1 })).toMatch(/over 5 MB/);
  });
});

describe("importFailure", () => {
  it("is null while the parse is pending, running or done", () => {
    for (const parseStatus of ["pending", "parsing", "parsed"] as const) expect(importFailure({ parseStatus, failureCode: null }, false, false)).toBeNull();
    expect(importFailure(undefined, false, false)).toBeNull();
  });
  it("names a scanned PDF apart from other failures", () => {
    expect(importFailure({ parseStatus: "failed", failureCode: "no_text_layer" }, false, false)).toMatch(/scanned image/);
    expect(importFailure({ parseStatus: "failed", failureCode: "model_error" }, false, false)).toMatch(/could not read/);
  });
  it("a lost id and a failed poll each say so", () => {
    expect(importFailure(undefined, true, true)).toMatch(/could not find/);
    expect(importFailure(undefined, true, false)).toMatch(/could not check/);
  });
});
