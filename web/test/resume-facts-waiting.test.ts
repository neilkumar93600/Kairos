import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn<(path: string, body?: unknown) => Promise<unknown>>(async () => ({ facts: [], resume: { id: "r1" } })));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), post }));

import { FactsWaiting } from "@/components/resume/facts-waiting";
import { addNewFacts, confirmFacts } from "@/hooks/use-resume";

const facts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, text: `Fact number ${i}` }));
const render = (props: Partial<Parameters<typeof FactsWaiting>[0]>) =>
  renderToStaticMarkup(createElement(FactsWaiting, { waiting: [], addable: 0, busy: null, onConfirmAll: () => {}, onAdd: () => {}, ...props }));

describe("resume page: facts from the upload that are waiting (T-017.3)", () => {
  it("says how many are waiting, shows the first three, links to the one-by-one review, and offers Confirm all", () => {
    const html = render({ waiting: facts(29) });
    expect(html).toContain("29 facts from your resume are waiting. Confirm them to add them here.");
    expect(html).toContain("Fact number 2");
    expect(html).not.toContain("Fact number 3");
    expect(html).toContain("And 26 more.");
    expect(html).toContain('href="/profile#facts"');
    expect(html).toContain("Confirm all 29");
  });

  it("hides at zero, and speaks of one fact as one", () => {
    expect(render({})).toBe("");
    const one = render({ waiting: facts(1) });
    expect(one).toContain("1 fact from your resume is waiting. Confirm it to add it here.");
    expect(one).toContain("Confirm it");
    expect(one).not.toContain("And ");
  });

  it("offers the confirmed facts an edited resume lacks, and waits while an edit is unsaved", () => {
    const html = render({ addable: 2 });
    expect(html).toContain("2 facts you confirmed are not on this resume yet.");
    expect(html).toContain("Add 2 newly confirmed facts");
    expect(html).not.toContain("waiting");
    expect(render({ addable: 2, saving: true })).toMatch(/<button[^>]*disabled[^>]*>Add 2 newly confirmed facts/);
    expect(render({ waiting: facts(2), busy: "confirm" })).toContain("Confirming…");
  });

  it("Confirm all calls the bulk confirm route with the ids; Add calls the resume's new-facts route", async () => {
    await confirmFacts(["f0", "f1"]);
    expect(post).toHaveBeenCalledWith("/profile/facts/confirm", { ids: ["f0", "f1"] });
    await expect(addNewFacts("r 1")).resolves.toEqual({ id: "r1" });
    expect(post).toHaveBeenCalledWith("/resumes/r%201/new-facts");
  });
});
