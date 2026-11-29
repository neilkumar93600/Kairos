import { describe, expect, it } from "vitest";
import { onboardingUpdateSchema, type Goal, type OnboardingUpdate } from "@auto-career/shared";
import {
  addChip,
  BUILD_ONLY,
  endFor,
  mergeRoles,
  nextAction,
  openAt,
  prefillRoles,
  ROLE_LIMITS,
  saveFor,
  skipBody,
  stepNumber,
  stepsFor,
  titlesFrom,
  type OpenData,
} from "@/lib/onboarding/flow";

/** A brand-new account: nothing stored, nothing drafted. */
const fresh: OpenData = {
  onboardingStep: "goals",
  formDraft: false,
  hasImport: false,
  factCount: 0,
  hasConfirmedFacts: false,
  hasPreferences: false,
  city: null,
  country: null,
  remoteDraft: false,
  workAuthDraft: false,
  seniorityDraft: false,
  targetRoles: [],
  name: "",
};
/** O2 to O4 answered in this tab (drafts), contact saved, roles saved; preferences not yet. */
const answered: OpenData = {
  ...fresh,
  hasImport: true,
  city: "Austin",
  country: "US",
  remoteDraft: true,
  workAuthDraft: true,
  seniorityDraft: true,
  targetRoles: ["Data Analyst"],
};

describe("stepsFor", () => {
  it("upload path is O1 to O7 in the final order", () => {
    expect(stepsFor("upload")).toEqual(["upload", "location", "work-auth", "target", "rules", "check", "done"]);
  });
  it("form and paste sit after the upload screen they were opened from, so Back returns to it", () => {
    expect(stepsFor("form")).toEqual(["upload", "form", "location", "work-auth", "target", "rules", "check", "done"]);
    expect(stepsFor("paste").slice(0, 3)).toEqual(["upload", "paste", "location"]);
  });
  it("numbers O1 to O6 out of 6; the O1 variants share 1 and done has no number", () => {
    expect(["upload", "form", "paste"].map((s) => stepNumber(s as never))).toEqual([1, 1, 1]);
    expect(stepNumber("location")).toBe(2);
    expect(stepNumber("check")).toBe(6);
    expect(stepNumber("done")).toBeNull();
  });
});

describe("openAt (spec 4 table)", () => {
  it("1: done never opens the wizard", () => {
    expect(openAt({ ...answered, onboardingStep: "done" })).toBeNull();
    expect(openAt({ ...fresh, onboardingStep: "done" })).toBeNull();
  });
  it("2: a fill-in form draft reopens the form", () => {
    expect(openAt({ ...fresh, formDraft: true })).toEqual({ step: "form", source: "form" });
  });
  it("3: new account (no import, no facts) opens at upload", () => {
    expect(openAt(fresh)).toEqual({ step: "upload", source: "upload" });
  });
  it("4: mid-parse (import stored, no facts yet) opens at location, not upload", () => {
    expect(openAt({ ...fresh, hasImport: true })).toEqual({ step: "location", source: "upload" });
  });
  it("4: blank city or country, or no remote answer, opens at location", () => {
    expect(openAt({ ...answered, city: "  " })?.step).toBe("location");
    expect(openAt({ ...answered, country: null })?.step).toBe("location");
    expect(openAt({ ...answered, remoteDraft: false })?.step).toBe("location");
  });
  it("5: no work authorization draft opens at work-auth", () => {
    expect(openAt({ ...answered, workAuthDraft: false })?.step).toBe("work-auth");
  });
  it("6: no roles or no seniority draft opens at target", () => {
    expect(openAt({ ...answered, targetRoles: [] })?.step).toBe("target");
    expect(openAt({ ...answered, seniorityDraft: false })?.step).toBe("target");
  });
  it("7: everything answered but preferences not saved opens at rules", () => {
    expect(openAt(answered)?.step).toBe("rules");
  });
  it("8: preferences saved but no confirmed fact or a blank name opens at check", () => {
    const saved = { ...fresh, factCount: 3, hasPreferences: true, onboardingStep: "rules" };
    expect(openAt({ ...saved, name: "Ada Lovelace" })?.step).toBe("check");
    expect(openAt({ ...saved, hasConfirmedFacts: true, name: " " })?.step).toBe("check");
  });
  it("9: otherwise opens at done", () => {
    expect(openAt({ ...fresh, factCount: 3, hasConfirmedFacts: true, hasPreferences: true, name: "Ada" })?.step).toBe("done");
  });

  it("legacy goals step with nothing else opens at upload", () => {
    expect(openAt({ ...fresh, onboardingStep: "goals" })?.step).toBe("upload");
  });
  it("legacy target step with roles but no import opens at upload", () => {
    expect(openAt({ ...fresh, onboardingStep: "target", targetRoles: ["X"] })?.step).toBe("upload");
  });
  it("legacy confirm-facts with facts and no preferences opens at location", () => {
    expect(openAt({ ...fresh, onboardingStep: "confirm-facts", factCount: 4 })).toEqual({ step: "location", source: "upload" });
  });
  it("legacy rules with preferences and no confirmed fact opens at check", () => {
    expect(openAt({ ...fresh, onboardingStep: "rules", factCount: 4, hasPreferences: true, name: "Ada" })?.step).toBe("check");
  });
  it("Google user with a name and everything done but the step not done opens at done", () => {
    expect(openAt({ ...fresh, onboardingStep: "rules", factCount: 2, hasConfirmedFacts: true, hasPreferences: true, name: "Ada" })?.step).toBe("done");
  });
  it("legacy server steps other than done are not read", () => {
    for (const onboardingStep of ["goals", "target", "resume", "confirm-facts", "rules", "template"])
      expect(openAt({ ...answered, onboardingStep })).toEqual(openAt(answered));
  });
  it("every opened step is on the path for its source", () => {
    const flags = [false, true];
    for (const formDraft of flags)
      for (const hasImport of flags)
        for (const hasPreferences of flags)
          for (const hasConfirmedFacts of flags) {
            const r = openAt({ ...answered, formDraft, hasImport, hasPreferences, hasConfirmedFacts, factCount: hasImport ? 0 : 2 });
            if (r) expect(stepsFor(r.source)).toContain(r.step);
          }
  });
});

describe("server step writes (AC-FLOW-1)", () => {
  /** Every PUT /profile/onboarding body a full run sends: each step left forward, then done on open (done.tsx). */
  function run(source: "upload" | "form" | "paste", goals: Goal[]): OnboardingUpdate[] {
    const bodies = stepsFor(source).slice(0, -1).flatMap((s) => saveFor(s, { goals, targetRoles: ["Data Analyst"] }) ?? []);
    return [...bodies, { step: "done" }];
  }

  for (const source of ["upload", "form", "paste"] as const)
    it(`${source}: the only steps sent are rules then done`, () => {
      expect(run(source, []).flatMap((b) => (b.step ? [b.step] : []))).toEqual(["rules", "done"]);
    });

  it("no body carries goals, target, resume or confirm-facts as a step", () => {
    const sent = run("upload", []).map((b) => b.step);
    for (const s of ["goals", "target", "resume", "confirm-facts"]) expect(sent).not.toContain(s);
  });
  it("O4 sends target roles with no step, and goals find only when none are stored", () => {
    expect(saveFor("target", { goals: [], targetRoles: ["Data Analyst"] })).toEqual({ targetRoles: ["Data Analyst"], goals: ["find"] });
    expect(saveFor("target", { goals: ["build"], targetRoles: ["Data Analyst"] })).toEqual({ targetRoles: ["Data Analyst"] });
  });
  it("upload, location, work-auth and check send nothing", () => {
    for (const s of ["upload", "form", "paste", "location", "work-auth", "check"] as const) expect(saveFor(s, { goals: [], targetRoles: ["X"] })).toBeNull();
  });
  it("skip setup writes done, plus find only when goals are empty", () => {
    expect(skipBody([])).toEqual({ step: "done", goals: ["find"] });
    expect(skipBody(["interview"])).toEqual({ step: "done" });
  });
  it("only need a resume writes build and done in one body", () => {
    expect(BUILD_ONLY).toEqual({ goals: ["build"], step: "done" });
  });
});

describe("target role prefill (AC-O4-2)", () => {
  const titles = ["Data Analyst", "Analyst Intern"];
  it("fills an untouched empty field with the parsed titles", () => {
    expect(prefillRoles([], false, titles)).toEqual(titles);
  });
  it("never replaces or reorders roles the user touched", () => {
    expect(prefillRoles(["Typed Role"], true, titles)).toEqual(["Typed Role"]);
    expect(prefillRoles([], true, titles)).toEqual([]);
  });
  it("never replaces roles already there (saved earlier)", () => {
    const saved = ["Saved Role"];
    expect(prefillRoles(saved, false, titles)).toBe(saved);
  });
  it("ROLE_LIMITS match onboardingUpdateSchema.targetRoles", () => {
    const ok = (targetRoles: string[]) => onboardingUpdateSchema.safeParse({ targetRoles }).success;
    const { max, minLen, maxLen } = ROLE_LIMITS;
    expect(ok(Array.from({ length: max }, (_, i) => `Role ${i}`))).toBe(true);
    expect(ok(Array.from({ length: max + 1 }, (_, i) => `Role ${i}`))).toBe(false);
    expect(ok(["x".repeat(minLen)]) && ok(["x".repeat(maxLen)])).toBe(true);
    expect(ok(["x".repeat(minLen - 1)]) || ok(["x".repeat(maxLen + 1)])).toBe(false);
  });
  it("titles are unique by case and spacing, capped at the onboarding max of 5", () => {
    const emps = ["Analyst", "analyst ", "A", "B1", "C1", "D1", "E1", "F1"].map((title) => ({ title }));
    expect(titlesFrom(emps)).toEqual(["Analyst", "B1", "C1", "D1", "E1"]);
  });
});

describe("endFor", () => {
  it("build beats find beats interview", () => {
    expect(endFor(["find", "build"])).toEqual({ href: "/resume", others: ["find"] });
    expect(endFor(["interview", "find"]).href).toBe("/matches");
    expect(endFor(["interview"]).href).toBe("/dashboard");
    expect(endFor(["look"]).href).toBe("/dashboard");
  });
});

describe("addChip", () => {
  it("ignores case duplicates and the cap", () => {
    const list = ["Frontend Developer"];
    expect(addChip(list, " frontend  developer ", 5, 2, 80)).toEqual(list);
    const full = ["a1", "b1", "c1", "d1", "e1"];
    expect(addChip(full, "New", 5, 2, 80)).toEqual(full);
    expect(addChip(list, "A", 5, 2, 80)).toEqual(list);
    expect(addChip(list, "x".repeat(81), 5, 2, 80)).toEqual(list);
    expect(addChip(list, "  Data   Analyst ", 5, 2, 80)).toEqual(["Frontend Developer", "Data Analyst"]);
  });
});

describe("mergeRoles", () => {
  it("keeps the first list first, then the saved roles, without case or spacing duplicates, up to 10", () => {
    expect(mergeRoles(["Frontend Developer"], ["frontend  developer", "Data Analyst"])).toEqual(["Frontend Developer", "Data Analyst"]);
    const saved = Array.from({ length: 10 }, (_, i) => `Saved Role ${i}`);
    expect(mergeRoles(["Typed Role"], saved)).toEqual(["Typed Role", ...saved.slice(0, 9)]);
  });
});

describe("nextAction", () => {
  it("reuse an existing base resume", () => {
    expect(nextAction({ baseResumeId: "r1" })).toBe("reuse");
    expect(nextAction({ baseResumeId: null })).toBe("create");
  });
});
