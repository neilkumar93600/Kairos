import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-me", () => ({ useMe: () => ({ data: { user: { id: "u1" } } }) }));
vi.mock("@/hooks/use-onboarding", () => ({
  useOnboarding: () => ({ startImport: { isPending: false, mutate: vi.fn() } }),
  usePollImport: () => ({ data: undefined, error: null, isPending: false }),
}));

import { AddResume } from "@/components/dashboard/profile/add-resume";

describe("profile add a resume (T-013)", () => {
  it("leads with the file upload; the textarea waits behind 'Paste the text instead'", () => {
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(AddResume)));
    expect(html).toContain("Drop your resume here or choose a file");
    expect(html).toMatch(/accept="\.pdf,\.docx,/);
    expect(html).toContain("Paste the text instead");
    expect(html).not.toContain("<textarea");
    expect(html.indexOf("Drop your resume")).toBeLessThan(html.indexOf("Paste the text instead"));
  });
});
