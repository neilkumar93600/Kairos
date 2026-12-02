import { describe, expect, it, vi } from "vitest";
import { groupFacts, looksLikeName, prefillName, runCheck, type CheckDeps } from "@/lib/onboarding/finish";

const deps = () => {
  const calls: string[] = [];
  const d: CheckDeps = {
    updateName: vi.fn(async () => void calls.push("name")),
    confirm: vi.fn(async () => void calls.push("confirm")),
    createBase: vi.fn(async () => void calls.push("base")),
  };
  return { d, calls };
};

describe("prefillName", () => {
  it("takes the account name first, then the resume's", () => {
    expect(prefillName("Priya Raman", "P Raman")).toBe("Priya Raman");
    expect(prefillName("  ", "Priya Raman")).toBe("Priya Raman");
    expect(prefillName("", null)).toBe("");
  });
  it("leaves the field empty when the resume's first line reads like a headline", () => {
    for (const headline of ["Software Engineer", "Senior Data Analyst", "Full Stack Developer", "CURRICULUM VITAE", "Resume", "Product Manager", "Account Executive", "Registered Nurse", "Technical Writer"])
      expect(prefillName("", headline)).toBe("");
  });
  it("keeps real names that contain a job word inside a longer word", () => {
    for (const name of ["Ana Cvetković", "Tom Leadbetter", "Jane Fuller", "Maria de la Cruz"]) expect(looksLikeName(name)).toBe(true);
  });
  it("refuses digits, an address and zero-width text", () => {
    expect(looksLikeName("priya@mail.com")).toBe(false);
    expect(looksLikeName("+1 415 555 0100")).toBe(false);
    expect(looksLikeName("​")).toBe(false);
  });
});

describe("runCheck", () => {
  const input = { name: "Priya Raman", savedName: "", ids: ["a", "b"], confirmedAny: false, base: "create" as const };

  it("Check later writes nothing: no name, no confirm, no base", async () => {
    const { d, calls } = deps();
    await runCheck("later", { ...input, confirmedAny: true }, d);
    expect(calls).toEqual([]);
  });

  it("Everything here is right writes the name, then confirms exactly the ids on screen", async () => {
    const { d, calls } = deps();
    await runCheck("all", input, d);
    expect(calls).toEqual(["name", "confirm"]);
    expect(d.confirm).toHaveBeenCalledWith(["a", "b"]);
    expect(d.createBase).not.toHaveBeenCalled();
  });

  it("refuses a blank name before any request", async () => {
    const { d, calls } = deps();
    await expect(runCheck("all", { ...input, name: "  " }, d)).rejects.toThrow("Enter your full name.");
    expect(calls).toEqual([]);
  });

  it("does not rewrite an unchanged name", async () => {
    const { d, calls } = deps();
    await runCheck("all", { ...input, savedName: "Priya Raman" }, d);
    expect(calls).toEqual(["confirm"]);
  });

  it("Continue never confirms: it writes a changed name, then makes the base", async () => {
    const { d, calls } = deps();
    await runCheck("continue", { ...input, confirmedAny: true }, d);
    expect(calls).toEqual(["name", "base"]);
    expect(d.confirm).not.toHaveBeenCalled();
  });

  it("Continue reuses a base made earlier in this run", async () => {
    const { d, calls } = deps();
    await runCheck("continue", { ...input, savedName: "Priya Raman", confirmedAny: true, base: "reuse" }, d);
    expect(calls).toEqual([]);
  });

  it("Continue with no confirmed fact sends nothing (no base without a confirm, AC-O6-5)", async () => {
    const { d, calls } = deps();
    await expect(runCheck("continue", input, d)).rejects.toThrow(/Confirm at least one fact/);
    expect(calls).toEqual([]);
  });
});

describe("groupFacts", () => {
  const f = (id: string, kind: "role" | "metric" | "skill" | "education" | "certification" | "project") => ({ id, kind, text: id, sourceSpan: null, confirmed: false });

  it("groups by kind into Jobs, Education, Skills, Projects when the import is gone", () => {
    const groups = groupFacts([f("s", "skill"), f("r", "role"), f("c", "certification"), f("m", "metric"), f("p", "project")]);
    expect(groups.map((g) => [g.title, g.facts.map((x) => x.id)])).toEqual([
      ["Jobs", ["r", "m"]],
      ["Education", ["c"]],
      ["Skills", ["s"]],
      ["Projects", ["p"]],
    ]);
  });

  it("puts each job's facts under that job when the import says which", () => {
    const groups = groupFacts([f("r", "role"), f("m", "metric"), f("s", "skill")], {
      employments: [{ id: "e1", title: "Analyst", company: "Acme", dates: "2021-2024" }],
      facts: [
        { id: "r", employmentId: "e1" },
        { id: "m", employmentId: "e1" },
        { id: "s", employmentId: null },
      ],
    });
    expect(groups.map((g) => [g.title, g.facts.map((x) => x.id)])).toEqual([
      ["Analyst, Acme", ["r", "m"]],
      ["Skills", ["s"]],
    ]);
  });
});
