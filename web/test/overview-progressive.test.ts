import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A query in one of three states: loading (undefined data), loaded, or failed.
type Q = { data?: unknown; error?: unknown };
const q = (s: Q) => ({ data: s.data, error: s.error ?? null, isPending: s.data === undefined && !s.error, isLoading: s.data === undefined && !s.error, refetch: vi.fn() });
const loading: Q = {};

let latestPending = false;
const state: Record<string, Q> = {};

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/dashboard" }));
vi.mock("@/hooks/use-me", () => ({ useMe: () => q(state.me) }));
vi.mock("@/hooks/use-profile", () => ({ useFacts: () => q(state.facts), useProfile: () => q(state.profile) }));
vi.mock("@/hooks/use-matches", () => ({ useMatches: () => q(state.matches), useMatchesSummary: () => q(state.summary ?? loading) }));
vi.mock("@/hooks/use-applications", () => ({ useApplications: (status?: string) => q(state[`apps:${status ?? "all"}`]) }));
vi.mock("@/components/shared/resume-upload", () => ({
  useLatestImport: () => ({ pending: latestPending, parse: undefined, failure: null }),
}));

import { OverviewPanel } from "@/components/dashboard/overview/overview-panel";

const me = { user: { id: "u1", name: "Neil" }, credits: { balance: 25, inFlight: 0, available: 25 }, goals: ["find"], targetRoles: [], targetCompanies: [], onboardingStep: "done" };
const prefs = { roles: ["Backend engineer"], locations: [], remoteOk: true, fitThreshold: 75 };
const submittedRow = { id: "a1", status: "submitted", submittedAt: new Date().toISOString(), job: { title: "SWE" }, company: { name: "Acme" } };
const render = () => renderToStaticMarkup(h(OverviewPanel));
const FULL_SKELETON = 'aria-label="Loading"';

beforeEach(() => {
  latestPending = false;
  Object.assign(state, { me: loading, facts: loading, profile: loading, matches: loading, summary: loading, "apps:draft": loading, "apps:submitted": loading, "apps:all": loading });
});

describe("overview progressive load (T-016.6)", () => {
  it("holds the whole page only until me resolves", () => {
    expect(render()).toContain(FULL_SKELETON);
  });

  it("keeps the full skeleton for an unfinished account on its way to the wizard", () => {
    state.me = { data: { ...me, onboardingStep: "goals" } };
    expect(render()).toContain(FULL_SKELETON);
  });

  it("renders the figures once me lands, while facts, profile and the import are still out", () => {
    state.me = { data: me };
    latestPending = true;
    const html = render();
    expect(html).not.toContain(FULL_SKELETON);
    expect(html).toContain("Credits available");
    expect(html).toContain(">25<");
    expect(html).toContain('data-loading="setup"'); // only the checklist waits
    expect(html).not.toContain("Finish setting up");
  });

  it("shows the checklist once facts, profile and the import are in", () => {
    Object.assign(state, { me: { data: me }, facts: { data: [] }, profile: { data: { preferences: null } } });
    const html = render();
    expect(html).not.toContain('data-loading="setup"');
    expect(html).toContain("Finish setting up");
  });
});

describe("overview Search status, no history yet (T-016.6)", () => {
  beforeEach(() => Object.assign(state, { me: { data: me }, "apps:submitted": { data: [] } }));

  it("replaces the chart and recent activity", () => {
    const html = render();
    expect(html).toContain("Search status");
    expect(html).not.toContain("Submitted per day");
    expect(html).not.toContain("Recent activity");
  });

  it("hides every line whose data is not known yet", () => {
    const html = render(); // profile and matches still loading
    expect(html).toContain("Kairos is reading new postings on Greenhouse, Lever and Ashby.");
    expect(html).toContain("Matches appear on the Matches page when a job clears your bar.");
    expect(html).not.toContain("Matching your confirmed facts");
    expect(html).not.toContain("Set preferences");
    expect(html).not.toContain("Nothing has cleared your bar yet");
    expect(html).not.toMatch(/ready\. Prepare one/);
    expect(html).not.toMatch(/Last checked|postings read/); // S-05, S-07: no server field
  });

  it("asks for rules when none are saved", () => {
    Object.assign(state, { facts: { data: [] }, profile: { data: { preferences: null } }, matches: { data: [] } });
    const html = render();
    expect(html).toContain("Add your roles and places so Kairos knows what to look for.");
    expect(html).toContain('href="/preferences"');
    expect(html).not.toContain("Matching your confirmed facts");
  });

  it("states the rules and says nothing cleared the bar when there are no matches", () => {
    Object.assign(state, { facts: { data: [] }, profile: { data: { preferences: prefs } }, matches: { data: [] } });
    const html = render();
    expect(html).toMatch(/Matching your confirmed facts against <span[^>]*>Backend engineer<\/span> in <span[^>]*>any location<\/span>, fit bar <span[^>]*>75<\/span>\./);
    expect(html).toContain("Nothing has cleared your bar yet. Kairos keeps checking.");
  });

  it("says what today's scoring did, with both ways out, when jobs were scored but none cleared the bar (T-017.1)", () => {
    const summary = { scoredToday: 20, bestBelowBar: 72, fitBar: 85, dailyCap: 20, capReached: true, factsWaiting: 29 };
    Object.assign(state, { facts: { data: [] }, profile: { data: { preferences: { ...prefs, fitThreshold: 85 } } }, matches: { data: [] }, summary: { data: summary } });
    const html = render();
    expect(html).toContain("Kairos scored 20 jobs today. The best was 72, under your fit bar of 85.");
    expect(html).toContain("More jobs are scored after 00:00 UTC.");
    expect(html).toMatch(/href="\/profile"[^>]*>Confirm your facts <span[^>]*>· 29 waiting/);
    expect(html).toMatch(/href="\/preferences"[^>]*>Change fit bar</);
    expect(html).not.toContain("Nothing has cleared your bar yet");
  });

  it("points to matches when some are ready", () => {
    const match = { id: "m1", status: "new", score: 80, job: { title: "SWE" }, company: { name: "Acme" } };
    Object.assign(state, { profile: { data: { preferences: prefs } }, matches: { data: [match] } });
    expect(render()).toContain("1 match ready. Prepare one to start a draft.");
  });

  it("leaves the next step out when matches failed", () => {
    Object.assign(state, { profile: { data: { preferences: prefs } }, matches: { error: new Error("down") } });
    expect(render()).not.toContain("Nothing has cleared your bar yet");
  });
});

describe("overview with history (T-016.6)", () => {
  it("shows the chart and recent activity, not Search status", () => {
    Object.assign(state, { me: { data: me }, "apps:submitted": { data: [submittedRow] } });
    const html = render();
    expect(html).toContain("Submitted per day");
    expect(html).toContain("Recent activity");
    expect(html).not.toContain("Search status");
  });
});

describe("overview rail below xl (T-016.6)", () => {
  it("stacks the rail content under the column, hidden only from xl", () => {
    state.me = { data: me };
    const html = render();
    expect(html).toMatch(/class="[^"]*xl:hidden[^"]*"><section aria-label="Your applications"/);
    expect(html).toContain("Top matches");
  });
});
