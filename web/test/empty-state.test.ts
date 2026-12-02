import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState } from "@/components/shared/empty-state";
import { postFans } from "@/content/blog-meta";

const preview = { caption: "What a draft looks like", sample: h("button", { type: "button" }, "Approve") };
const html = (props: Partial<Parameters<typeof EmptyState>[0]>) =>
  renderToStaticMarkup(h(EmptyState, { title: "Your queue is empty", body: "Drafts land here.", ...props }));

describe("EmptyState preview slot (T-016.1)", () => {
  it("labels the preview SAMPLE, captions it, and makes the sample inert", () => {
    const out = html({ preview });
    expect(out).toContain('<figcaption class="text-sm text-faint">What a draft looks like</figcaption>');
    expect(out).toContain('<span aria-hidden="true">Sample</span><span class="sr-only">Sample data</span>');
    expect(out).toMatch(/<div inert="" class="es-preview__body"><button type="button">Approve<\/button><\/div>/);
  });

  it("shows one picture: the preview wins over the fan", () => {
    const out = html({ preview, fan: postFans.setup });
    expect(out).toContain("es-preview");
    expect(out).not.toContain("es-fan");
  });

  it("keeps the fan when there is no preview, and draws neither in the flat form", () => {
    expect(html({ fan: postFans.setup })).toContain("es-fan");
    const flat = html({ flat: true, preview, fan: postFans.setup });
    expect(flat).not.toContain("es-preview");
    expect(flat).not.toContain("es-fan");
  });
});
