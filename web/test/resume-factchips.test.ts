import { describe, expect, it } from "vitest";
import { factChipLabel } from "@/components/resume/bits";

describe("factChipLabel", () => {
  it("shows the kind and the first four words, ellipsis only when cut", () => {
    expect(factChipLabel({ kind: "metric", text: "Cut p95 latency 40% across the checkout service" })).toBe("Metric · Cut p95 latency 40%…");
    expect(factChipLabel({ kind: "skill", text: "  TypeScript " })).toBe("Skill · TypeScript");
  });
});
