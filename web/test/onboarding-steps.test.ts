// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLANS, preferencesSchema } from "@auto-career/shared";
import { LOCATION_LIMITS } from "@/components/onboarding/steps/location";
import { FIT_RANGE } from "@/components/onboarding/steps/rules";
import { Wizard } from "@/components/onboarding/wizard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("next/image", () => ({ default: ({ alt }: { alt: string }) => createElement("img", { alt }) }));
vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: string; className?: string }) => createElement("a", { href, className }, children) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.scrollTo = () => {};

const UID = "u1";
const draft = (name: string, value: unknown) => sessionStorage.setItem(`kairos.onboarding.form.${UID}.${name}`, typeof value === "string" ? value : JSON.stringify(value));
const plan = (id: string) => PLANS.find((p) => p.id === id)!;

type Call = { method: string; path: string; body: unknown };
let calls: Call[];
let refuse: Set<string>;
let root: Root;
let el: HTMLDivElement;

const STORED = {
  phone: "+1 555 0100",
  city: null as string | null,
  country: null as string | null,
  linkedinUrl: "https://www.linkedin.com/in/sample",
  githubUrl: "https://github.com/sample",
  portfolioUrl: "https://sample.dev",
};

function server(me: { targetRoles?: string[]; plan?: string }, profile: Partial<typeof STORED> = {}) {
  const body: Record<string, unknown> = {
    "GET /me": {
      user: { id: UID, email: "a@example.com", name: "" },
      plan: plan(me.plan ?? "free"),
      credits: { balance: 0, inFlight: 0, available: 0 },
      goals: ["find"],
      targetRoles: me.targetRoles ?? [],
      targetCompanies: [],
      onboardingStep: "goals",
      forwardingAddress: null,
      subscription: null,
    },
    "GET /profile": { profile: { ...STORED, ...profile, preferences: null, goals: ["find"], targetRoles: me.targetRoles ?? [], targetCompanies: [], onboardingStep: "goals", forwardingAddress: "" } },
    "GET /profile/facts": { facts: [{ id: "f1", kind: "skill", text: "TypeScript", sourceSpan: null, confirmed: false }] },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const path = url.replace(/^\/api/, "");
      if (method !== "GET") calls.push({ method, path, body: JSON.parse(String(init.body)) });
      const key = `${method} ${path}`;
      if (refuse.has(key)) return new Response(JSON.stringify({ error: { code: "invalid", message: "Refused by the server." } }), { status: 400 });
      return new Response(JSON.stringify(body[key] ?? { ok: true }), { status: 200 });
    }),
  );
}

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function open() {
  await act(async () => root.render(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(Wizard))));
  await settle();
}

const h1 = () => el.querySelector("h1")?.textContent;
const button = (text: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
const radios = () => [...el.querySelectorAll<HTMLInputElement>(".ob-stage input[type=radio]")];
const radio = (label: string) => radios().find((r) => r.parentElement?.textContent?.trim() === label)!;
const brief = () => [...el.querySelectorAll(".ob-brief__row")].map((r) => `${r.querySelector("dt")?.textContent}: ${r.querySelector("dd")?.textContent}`);

async function type(id: string, value: string) {
  const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(target: HTMLElement) {
  await act(async () => target.click());
  await settle();
}

async function addChip(id: string, value: string) {
  await type(id, value);
  await act(async () => el.querySelector<HTMLInputElement>(`#${id}`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}

beforeEach(() => {
  calls = [];
  refuse = new Set();
  sessionStorage.clear();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});

afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

describe("O2 location", () => {
  it("has no remote answer preselected and keeps Continue off until city, country and remote are answered", async () => {
    server({});
    await open();
    expect(h1()).toBe("Where are you based?");
    expect(radios().map((r) => r.checked)).toEqual([false, false]);
    expect(button("Continue").disabled).toBe(true);
    await type("ob-city", "Austin");
    await type("ob-country", "United States");
    expect(button("Continue").disabled).toBe(true);
    await click(radio("No"));
    expect(button("Continue").disabled).toBe(false);
    await type("ob-city", "  ");
    expect(button("Continue").disabled).toBe(true);
  });

  it("saves city and country with the stored phone and links unchanged, holds places and remote for the rules, writes no step", async () => {
    server({});
    await open();
    await type("ob-city", " Austin ");
    await type("ob-country", "United States");
    await addChip("ob-locations", "Remote US");
    await click(radio("Yes"));
    expect(brief()).toContain("Places: Remote US, remote fine");
    await click(button("Continue"));
    expect(calls).toEqual([{ method: "PUT", path: "/profile/contact", body: { ...STORED, city: "Austin", country: "United States" } }]);
    expect(h1()).toBe("Where can you work?");
    expect(JSON.parse(sessionStorage.getItem(`kairos.onboarding.form.${UID}.locations`)!)).toEqual(["Remote US"]);
    expect(sessionStorage.getItem(`kairos.onboarding.form.${UID}.remote`)).toBe("true");
  });

  it("stays on the screen with the reason when the contact save is refused", async () => {
    server({});
    refuse.add("PUT /profile/contact");
    await open();
    await type("ob-city", "Austin");
    await type("ob-country", "United States");
    await click(radio("No"));
    await click(button("Continue"));
    expect(h1()).toBe("Where are you based?");
    expect(el.querySelector(".ob-error")?.textContent).toContain("Refused by the server.");
  });
});

describe("O3 work authorization", () => {
  beforeEach(() => draft("remote", true));

  it("offers the four answers with none picked, and Continue stays off until one is", async () => {
    server({}, { city: "Austin", country: "United States" });
    await open();
    expect(h1()).toBe("Where can you work?");
    expect(radios().map((r) => r.parentElement?.textContent?.trim())).toEqual([
      "Citizen or permanent resident",
      "Need visa sponsorship now",
      "Will need sponsorship later",
      "On OPT or STEM OPT",
    ]);
    expect(radios().some((r) => r.checked)).toBe(false);
    expect(button("Continue").disabled).toBe(true);
    await click(radio("On OPT or STEM OPT"));
    expect(button("Continue").disabled).toBe(false);
    expect(brief()).toContain("Work authorization: On OPT or STEM OPT");
    await click(button("Continue"));
    expect(calls).toEqual([]);
    expect(h1()).toBe("Which jobs do you want?");
  });
});

describe("O5 rules", () => {
  beforeEach(() => {
    draft("locations", ["Austin", "Remote US"]);
    draft("remote", false);
    draft("work-auth", "needs_sponsorship_later");
    draft("seniority", ["mid", "senior"]);
  });

  it("saves the O2 to O4 answers, not the defaults, then step rules; no Autopilot control or request", async () => {
    server({ targetRoles: ["Data Analyst"] }, { city: "Austin", country: "United States" });
    await open();
    expect(h1()).toBe("Your rules");
    expect(el.textContent).toContain("You approve every application before it is sent.");
    expect(el.textContent).not.toContain("Autopilot");
    expect(el.querySelectorAll(".ob-stage input[type=checkbox]").length).toBe(0);
    await type("ob-salary", "90,000");
    await click(button("Continue"));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["PUT /profile/preferences", "PUT /profile/onboarding"]);
    expect(calls[0].body).toEqual({
      roles: ["Data Analyst"],
      seniority: ["mid", "senior"],
      locations: ["Austin", "Remote US"],
      remoteOk: false,
      workAuthorization: "needs_sponsorship_later",
      salaryFloorUsd: 90000,
      excludedCompanies: [],
      excludedKeywords: [],
      fitThreshold: 75,
      maxApplicationsPerCompanyPer30Days: 2,
    });
    expect(calls[1].body).toEqual({ step: "rules" });
    expect(calls.some((c) => /autopilot/i.test(c.path))).toBe(false);
  });

  it("sends no step when the preferences save is refused", async () => {
    server({ targetRoles: ["Data Analyst"] }, { city: "Austin", country: "United States" });
    refuse.add("PUT /profile/preferences");
    await open();
    await click(button("Continue"));
    expect(calls.map((c) => c.path)).toEqual(["/profile/preferences"]);
    expect(h1()).toBe("Your rules");
    expect(el.querySelector(".ob-error")?.textContent).toContain("Refused by the server.");
  });

  it("refuses a bad salary on the field and saves nothing", async () => {
    server({ targetRoles: ["Data Analyst"] }, { city: "Austin", country: "United States" });
    await open();
    await type("ob-salary", "lots");
    await click(button("Continue"));
    expect(calls).toEqual([]);
    expect(el.querySelector("#ob-salary-error")?.textContent).toBe("Enter a whole number from 0 to 1,000,000, or leave it empty.");
  });

  it("names the Autopilot limit only on a plan that has one, from plans.ts", async () => {
    const paid = PLANS.find((p) => p.autopilotDailySendCap > 0)!;
    server({ targetRoles: ["Data Analyst"], plan: paid.id }, { city: "Austin", country: "United States" });
    await open();
    expect(el.textContent).toContain(`Autopilot is off. You can turn it on later, within a daily limit of ${paid.autopilotDailySendCap}.`);
  });
});

describe("form bounds match the schema", () => {
  const base = { roles: ["Data Analyst"], seniority: ["mid"], locations: [] as string[], remoteOk: true, workAuthorization: "citizen_or_pr", salaryFloorUsd: null, excludedCompanies: [], excludedKeywords: [], fitThreshold: 75, maxApplicationsPerCompanyPer30Days: 2 };
  const ok = (p: Partial<typeof base>) => preferencesSchema.safeParse({ ...base, ...p }).success;

  it("locations", () => {
    expect(ok({ locations: Array.from({ length: LOCATION_LIMITS.max }, (_, i) => `City ${i}`) })).toBe(true);
    expect(ok({ locations: Array.from({ length: LOCATION_LIMITS.max + 1 }, (_, i) => `City ${i}`) })).toBe(false);
    expect(ok({ locations: ["x".repeat(LOCATION_LIMITS.minLen)] })).toBe(true);
    expect(ok({ locations: ["x".repeat(LOCATION_LIMITS.minLen - 1)] })).toBe(false);
    expect(ok({ locations: ["x".repeat(LOCATION_LIMITS.maxLen + 1)] })).toBe(false);
  });

  it("fit bar", () => {
    expect([FIT_RANGE.min, FIT_RANGE.max].map((fitThreshold) => ok({ fitThreshold }))).toEqual([true, true]);
    expect([FIT_RANGE.min - 1, FIT_RANGE.max + 1].map((fitThreshold) => ok({ fitThreshold }))).toEqual([false, false]);
  });
});

describe("source checks", () => {
  const dir = join(__dirname, "../components/onboarding");
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
  const sources = files(dir).filter((f) => f.endsWith(".tsx")).map((f) => [f, readFileSync(f, "utf8")] as const);

  it("onboarding makes no Autopilot request (AC-O5-1)", () => {
    expect(sources.filter(([, s]) => /["'`]\/[^"'`]*autopilot/i.test(s)).map(([f]) => f)).toEqual([]);
  });

  it("only a user's own change handler sets work authorization (AC-O3-2, INV-9)", () => {
    const writers = sources.flatMap(([f, s]) => [...s.matchAll(/setWorkAuthorization\(.*$/gm)].map((m) => `${f.slice(dir.length + 1).replace(/\\/g, "/")}: ${m[0]}`));
    expect(writers.filter((w) => !w.startsWith("wizard.tsx")).sort()).toEqual([
      "form/work-auth.tsx: setWorkAuthorization(WORK_AUTHORIZATIONS.find((w) => w === e.target.value) ?? null)}",
      "steps/work-auth.tsx: setWorkAuthorization(WORK_AUTHORIZATIONS.find((w) => w === v) ?? null)}",
    ]);
  });
});
