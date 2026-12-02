import { describe, expect, it } from "vitest";
import type { Match } from "@/hooks/use-matches";
import { resumeItem, resumeState } from "@/components/dashboard/overview/resume-step";
import { topMatches } from "@/components/dashboard/overview/overview-rail";

const fact = (confirmed: boolean) => ({ confirmed });

describe("setup checklist resume row (T-013)", () => {
  it("is done only once a fact is confirmed, whatever the latest import says", () => {
    expect(resumeState([fact(false), fact(true)], "failed")).toBe("done");
    expect(resumeItem({ facts: [fact(true)], parse: undefined, failure: null, setupDone: true }).done).toBe(true);
  });

  it("asks to check what was read when facts exist but none is confirmed", () => {
    const item = resumeItem({ facts: [fact(false), fact(false)], parse: "parsed", failure: null, setupDone: true });
    expect(item).toMatchObject({ done: false, title: "Check what we read", href: "/profile#facts" });
    expect(item.hint).toContain("2 facts");
  });

  it("says it is reading while the import is pending or parsing", () => {
    for (const parse of ["pending", "parsing"] as const)
      expect(resumeItem({ facts: [], parse, failure: null, setupDone: true })).toMatchObject({ title: "Reading your resume…", done: false });
  });

  it("says the read failed, with the import's reason, and offers a retry on Profile (the founder's account)", () => {
    const item = resumeItem({ facts: [], parse: "failed", failure: "Kairos could not read this resume. Try another file or paste the text.", setupDone: true });
    expect(item).toMatchObject({ title: "We could not read your resume", cta: "Try again", href: "/profile#add-resume", done: false });
    expect(item.hint).toMatch(/could not read this resume/);
  });

  it("asks for an upload when nothing is known, to Profile once setup is done and to the wizard before", () => {
    expect(resumeItem({ facts: [], parse: undefined, failure: null, setupDone: true })).toMatchObject({ title: "Add your resume", cta: "Upload resume", href: "/profile#add-resume" });
    expect(resumeItem({ facts: [], parse: undefined, failure: null, setupDone: false }).href).toBe("/onboarding");
  });

  it("keeps one key across states, so the row animates to done instead of remounting", () => {
    const keys = new Set(
      (["pending", "failed", "parsed", undefined] as const).flatMap((parse) => [
        resumeItem({ facts: [], parse, failure: null, setupDone: true }).key,
        resumeItem({ facts: [fact(false)], parse, failure: null, setupDone: true }).key,
        resumeItem({ facts: [fact(true)], parse, failure: null, setupDone: true }).key,
      ]),
    );
    expect([...keys]).toEqual(["resume"]);
  });
});

const m = (id: string, score: number | null, status: Match["status"] = "new") =>
  ({ id, score, status, reasons: [], createdAt: "", job: { id, title: id, location: null, remote: false, applyUrl: "", firstSeenAt: "" }, company: { name: "Co", ats: "lever" } }) as unknown as Match;

describe("overview rail top matches", () => {
  it("lists new matches only, best fit first, unscored last, four at most", () => {
    const rows = [m("a", 70), m("b", 90, "queued"), m("c", null), m("d", 95), m("e", 80), m("f", 60), m("g", 75)];
    expect(topMatches(rows).map((r) => r.id)).toEqual(["d", "e", "g", "a"]);
    expect(topMatches([m("c", null), m("a", 10)]).map((r) => r.id)).toEqual(["a", "c"]);
  });
});
