import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetOnboarding, readDraft, storeImport, storedImport, writeDraft } from "@/lib/onboarding/session";

/** Just enough of sessionStorage for the helpers. */
function fakeStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("forgetOnboarding", () => {
  it("drops every kairos.onboarding. key and nothing else", () => {
    const store = fakeStorage({
      "kairos.onboarding.importId": "imp-1",
      "kairos.onboarding.resumeId": "{}",
      "kairos.onboarding.baseId": "r1",
      "kairos.onboarding.form.u2.contact": "{}",
      "kairos.onboarding.form.u2.seniority": "[\"mid\"]",
      "kairos.newsletter.seen": "1",
    });
    vi.stubGlobal("sessionStorage", store);
    forgetOnboarding();
    expect([...store.map.keys()]).toEqual(["kairos.newsletter.seen"]);
  });

  it("does nothing when storage is blocked", () => {
    vi.stubGlobal("sessionStorage", {
      get length(): number {
        throw new Error("blocked");
      },
    });
    expect(() => forgetOnboarding()).not.toThrow();
  });
});

describe("drafts", () => {
  it("round-trip per user under kairos.onboarding., and null removes", () => {
    const store = fakeStorage({});
    vi.stubGlobal("sessionStorage", store);
    writeDraft("u1", "seniority", ["mid", "senior"]);
    writeDraft("u1", "remote", false);
    expect(readDraft("u1", "seniority")).toEqual(["mid", "senior"]);
    expect(readDraft("u1", "remote")).toBe(false);
    expect(readDraft("u2", "seniority")).toBeNull();
    expect([...store.map.keys()].every((k) => k.startsWith("kairos.onboarding.form.u1."))).toBe(true);
    writeDraft("u1", "remote", null);
    expect(readDraft("u1", "remote")).toBeNull();
  });

  it("a corrupt draft reads as none", () => {
    vi.stubGlobal("sessionStorage", fakeStorage({ "kairos.onboarding.form.u1.locations": "{not json" }));
    expect(readDraft("u1", "locations")).toBeNull();
  });

  it("the import id is kept for a reload", () => {
    vi.stubGlobal("sessionStorage", fakeStorage({}));
    storeImport("imp-9");
    expect(storedImport()).toBe("imp-9");
    storeImport(null);
    expect(storedImport()).toBeNull();
  });
});
