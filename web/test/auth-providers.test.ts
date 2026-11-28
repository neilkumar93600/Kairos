import { describe, expect, it } from "vitest";
import { socialProviders } from "@/hooks/use-auth-providers";

describe("socialProviders", () => {
  it("Google off: email only leaves no social buttons", () => {
    expect(socialProviders(["email"])).toEqual([]);
  });
  it("Google on: only Google", () => {
    expect(socialProviders(["email", "google"])).toEqual(["google"]);
  });
  it("loading or empty gives none", () => {
    expect(socialProviders(undefined)).toEqual([]);
    expect(socialProviders([])).toEqual([]);
  });
});
