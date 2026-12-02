import { describe, expect, it } from "vitest";
import type { Resume } from "@auto-career/shared";
import type { Fact } from "@/hooks/use-profile";
import { ACCENTS, TEMPLATES, addKeyword, contrastOnWhite, keywordPlan, resumeCheck, toInput, visibleLines, type FactMap } from "@/components/resume/model";
import { TEMPLATE_IDS } from "@auto-career/shared";

const fact = (id: string, confirmed: boolean, text = id): Fact => ({ id, kind: "skill", text, sourceSpan: null, confirmed });
const facts: FactMap = new Map([fact("f-go", true, "Go"), fact("f-k8s", false, "Kubernetes"), fact("f-ms", true, "Cut latency from 480 ms to 190 ms")].map((f) => [f.id, f]));

function doc(): Resume {
  return {
    id: "r",
    name: "Base",
    updatedAt: "2026-12-01T00:00:00.000Z",
    density: "comfortable",
    contact: { name: "A", email: "a@example.com", phone: "1", location: "Austin, TX", links: [] },
    sections: [
      {
        id: "s-exp",
        kind: "experience",
        title: "Experience",
        hidden: false,
        entries: [{ id: "e1", heading: "Engineer", subheading: null, meta: "2024", headingFactId: null, hidden: false, lines: [{ id: "l1", section: "Experience", text: "Cut latency with a cache", factIds: ["f-ms"] }] }],
      },
      { id: "s-skills", kind: "skills", title: "Skills", hidden: false, entries: [] },
    ],
  };
}

/** Every printed line cites at least one fact, and every fact it cites is confirmed. */
const allCitedAndConfirmed = (d: Resume) => visibleLines(d).every(({ line }) => line.factIds.length > 0 && line.factIds.every((id) => facts.get(id)?.confirmed));

describe("Job match never puts uncited text on the page (INV-2)", () => {
  const text = "cut latency with a cache";

  it("a keyword no fact backs is 'not in your facts', and adding it changes nothing", () => {
    const plan = keywordPlan({ term: "Rust", factIds: [] }, text, facts);
    expect(plan).toEqual({ kind: "not_in_facts" });
    const d = doc();
    expect(addKeyword(d, "s-skills", "Rust", plan)).toBe(d);
  });

  it("a fact id the user does not have counts as no fact", () => {
    expect(keywordPlan({ term: "Rust", factIds: ["f-someone-else"] }, text, facts)).toEqual({ kind: "not_in_facts" });
  });

  it("a keyword backed only by an unconfirmed fact asks for confirmation and adds nothing", () => {
    const plan = keywordPlan({ term: "Kubernetes", factIds: ["f-k8s"] }, text, facts);
    expect(plan).toEqual({ kind: "confirm", factIds: ["f-k8s"] });
    const d = doc();
    expect(addKeyword(d, "s-skills", "Kubernetes", plan)).toBe(d);
  });

  it("a keyword with a confirmed fact is added citing only confirmed facts", () => {
    const plan = keywordPlan({ term: "Go", factIds: ["f-go", "f-k8s"] }, text, facts);
    expect(plan).toEqual({ kind: "add", factIds: ["f-go"] });
    const next = addKeyword(doc(), "s-skills", "Go", plan);
    const added = visibleLines(next).find((l) => l.line.text === "Go");
    expect(added?.line.factIds).toEqual(["f-go"]);
    expect(allCitedAndConfirmed(next)).toBe(true);
  });

  it("a keyword already on the page is left alone", () => {
    const plan = keywordPlan({ term: "Latency", factIds: [] }, text, facts);
    expect(plan).toEqual({ kind: "in_resume" });
    const d = doc();
    expect(addKeyword(d, "s-skills", "Latency", plan)).toBe(d);
  });

  it("over any mix of keywords, every added line stays cited by confirmed facts", () => {
    const kws = [
      { term: "Rust", factIds: [] },
      { term: "Kubernetes", factIds: ["f-k8s"] },
      { term: "Go", factIds: ["f-go"] },
      { term: "Terraform", factIds: ["f-gone"] },
    ];
    const end = kws.reduce((d, k) => addKeyword(d, "s-skills", k.term, keywordPlan(k, text, facts)), doc());
    expect(visibleLines(end).map((l) => l.line.text)).toEqual(["Cut latency with a cache", "Go"]);
    expect(allCitedAndConfirmed(end)).toBe(true);
  });
});

describe("Score", () => {
  it("flags a line that drops the number its confirmed fact holds", () => {
    const c = resumeCheck(doc(), facts, { pages: 1, longLineIds: [] });
    const m = c.checks.find((x) => x.id === "metrics");
    expect(m?.status).toBe("fail");
    expect(m?.targets[0].lineId).toBe("l1");
    expect(c.stats.metrics).toEqual({ done: 0, of: 1 });
    expect(c.stats.cited).toEqual({ done: 1, of: 1 });
    expect(c.stats.pages).toBe(1);
  });

  it("completion counts contact fields and visible sections with content", () => {
    const c = resumeCheck(doc(), facts, null);
    // 4 contact fields filled, 1 of 2 visible sections has content.
    expect(c.stats.completion).toEqual({ done: 5, of: 6 });
  });
});

describe("templates and accents", () => {
  it("offers exactly the shared template ids", () => expect(TEMPLATES.map((t) => t.id).sort()).toEqual([...TEMPLATE_IDS].sort()));
  it("every accent reaches 4.5:1 on white", () => {
    for (const a of ACCENTS) if (a.value) expect(contrastOnWhite(a.value), a.name).toBeGreaterThanOrEqual(4.5);
  });
  it("a save keeps the chosen template and accent", () => {
    const input = toInput({ ...doc(), templateId: "serif", accent: "#1F4E79" });
    expect(input.templateId).toBe("serif");
    expect(input.accent).toBe("#1F4E79");
    expect("templateId" in toInput(doc())).toBe(false);
  });
});
