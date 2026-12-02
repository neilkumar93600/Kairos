import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SampleStatusLine } from "@/components/dashboard/applications/applications-table";
import { FitHeader, SAMPLE_APPROVE_HINT, SampleDraft } from "@/components/dashboard/queue/draft-fit";
import { EmptyState } from "@/components/shared/empty-state";
import { postFans } from "@/content/blog-meta";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("queue empty state: SAMPLE draft preview (T-016.7)", () => {
  const html = renderToStaticMarkup(
    h(EmptyState, { title: "Your queue is empty", body: "Drafts wait here.", preview: { caption: "This is what lands here.", sample: h(SampleDraft) } }),
  );

  it("renders the sample inside the inert, SAMPLE-labelled preview, not the blog fan", () => {
    expect(html).toMatch(/<div inert="" class="es-preview__body">/);
    expect(html).toContain('<span class="sr-only">Sample data</span>');
    expect(html).not.toContain("es-fan");
  });

  it("shows fake data only: sample role, two fit reasons, three lines each citing a fact", () => {
    const t = text(html);
    expect(t).toContain("Sample role");
    expect(t).toContain("Example Co · Remote");
    expect(t).toContain("Why it fits");
    expect(html.match(/>Cites</g)).toHaveLength(3);
    expect(html.match(/href="#fact-sample-/g)).toHaveLength(3);
  });

  it("never offers a working Approve (INV-3): aria-disabled with the sample hint", () => {
    expect(html).toMatch(new RegExp(`<button [^>]*type="button" aria-disabled="true" title="${SAMPLE_APPROVE_HINT}">Approve</button>`));
    expect(html.match(/<button /g)).toHaveLength(1);
  });
});

describe("FitHeader", () => {
  it("draws nothing without a real score (INV-1)", () => {
    expect(renderToStaticMarkup(h(FitHeader, { fit: null }))).toBe("");
  });

  it("shows the score and every reason", () => {
    const t = text(renderToStaticMarkup(h(FitHeader, { fit: { score: 81, reasons: ["Uses Go", "Remote OK", "Entry level"] } })));
    expect(t).toContain("81 fit out of 100");
    expect(t).toMatch(/Uses Go.*Remote OK.*Entry level/);
  });
});

describe("applications empty state: SAMPLE status line", () => {
  it("names the three steps in order and when a credit is used", () => {
    const t = text(renderToStaticMarkup(h(SampleStatusLine)));
    expect(t).toMatch(/Approved.*Sending.*Submitted/);
    expect(t).toContain("One credit is used only at Submitted.");
  });
});

it("the queue and applications blog fan is gone (D16: fan on Matches only)", () => {
  expect(Object.keys(postFans)).toEqual(["setup"]);
});
