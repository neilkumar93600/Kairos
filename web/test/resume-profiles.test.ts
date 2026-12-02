import { describe, expect, it } from "vitest";
import type { ResumeSummary } from "@auto-career/shared";
import { ApiError } from "@/lib/api";
import { actionError, atLimit, limitText, profileCount } from "@/components/resume/profiles-model";

const row = (p: string) => ({ resumeProfileId: p }) as ResumeSummary;

describe("resume profile limit", () => {
  it("counts distinct profiles, not resumes", () => expect(profileCount([row("a"), row("a"), row("b")])).toBe(2));
  it("1-profile plan is full after one", () => expect(atLimit([row("a")], 1)).toBe(true));
  it("3-profile plan has room at two", () => expect(atLimit([row("a"), row("b")], 3)).toBe(false));
  it("403 says paid plans are not open and uses the plan number", () => {
    const m = actionError(new ApiError(403, "forbidden", "x"), 3);
    expect(m).toBe(limitText(3));
    expect(m).toMatch(/pricing page/);
    expect(m).toMatch(/3 resume profiles/);
  });
  it("other errors get plain words", () => expect(actionError(new Error("boom"), 1)).toMatch(/Try again/));
});
