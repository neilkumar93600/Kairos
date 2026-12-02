import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, MatchesSummary } from "@/hooks/use-matches";

/**
 * T-017.1: the Matches page lists jobs under the bar to browse only, and says in numbers why nothing cleared it.
 * INV-1: a below_bar job can never show Prepare or Pass, on the page, on a card or in the drawer.
 */
const state: { matches?: Match[]; summary?: MatchesSummary; prefs?: unknown } = {};
const mutate = vi.fn();
const mutation = { mutate, isPending: false, isError: false, variables: undefined, error: null };

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/matches", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-matches", () => ({
  // Models the server's first page: score desc, 100 rows; plain is status new only, belowBar adds below_bar.
  useMatches: ({ belowBar = false }: { belowBar?: boolean } = {}) => ({
    data: (state.matches ?? [])
      .filter((r) => r.status === "new" || (belowBar && r.status === "below_bar"))
      .sort((x, y) => (y.score ?? -1) - (x.score ?? -1))
      .slice(0, 100),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchesSummary: () => ({ data: state.summary }),
  useMatchActions: () => ({ queue: mutation, skip: mutation, save: mutation }),
  useSavedJobIds: () => ({ data: new Set<string>(), isSuccess: true }),
}));
vi.mock("@/hooks/use-profile", () => ({ useProfile: () => ({ data: { preferences: state.prefs ?? null } }) }));
vi.mock("@/hooks/use-jobs", () => ({ useJobFit: () => ({ isLoading: true }) }));
// The sheet portals, which server rendering drops: render an open sheet inline so the drawer's controls can be read.
vi.mock("@/components/ui/sheet", async () => {
  const { createElement, Fragment } = await import("react");
  const pass = ({ children }: { children?: React.ReactNode }) => createElement(Fragment, null, children);
  return {
    Sheet: ({ open, children }: { open?: boolean; children?: React.ReactNode }) => (open ? createElement(Fragment, null, children) : null),
    SheetContent: pass,
    SheetTitle: pass,
    SheetDescription: pass,
    SheetClose: ({ children }: { children?: React.ReactNode }) => createElement("button", null, children),
  };
});

import { MatchList } from "@/components/dashboard/matches/match-list";
import { MatchCard } from "@/components/dashboard/matches/match-card";
import { JobDrawer } from "@/components/dashboard/matches/job-drawer";
import { belowBarOf, feedOf, feedSections } from "@/components/dashboard/matches/jobs-feed";
import { scoredTodayText } from "@/components/dashboard/matches/scored-today";

const m = (id: string, status: string, score: number | null): Match => ({
  id,
  score,
  reasons: ["Title matches your target roles"],
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  job: { id: `job-${id}`, title: `Engineer ${id}`, location: "Remote", remote: true, applyUrl: "https://example.com/j", firstSeenAt: "2026-12-01T00:00:00.000Z" },
  company: { name: `Company ${id}`, ats: "lever" },
});

const summary = (over: Partial<MatchesSummary> = {}): MatchesSummary => ({ scoredToday: 20, bestBelowBar: 72, fitBar: 85, dailyCap: 20, capReached: true, factsWaiting: 29, ...over });
const prefs = { roles: ["Backend engineer"], locations: [], remoteOk: true, fitThreshold: 85 };
const page = () => renderToStaticMarkup(h(MatchList));
const PREPARE = />Prepare application</;

beforeEach(() => {
  mutate.mockClear();
  Object.assign(state, { matches: [], summary: undefined, prefs });
});

describe("belowBarOf", () => {
  const rows = [m("a", "new", 90), m("b", "below_bar", 72), m("c", "below_bar", null), m("d", "skipped", 60), m("e", "expired", 70), m("f", "queued", 88)];
  it("keeps only scored below_bar rows, and feedOf never takes one", () => {
    expect(belowBarOf(rows).map((r) => r.id)).toEqual(["b"]);
    expect(feedOf(rows).map((r) => r.id)).toEqual(["a"]);
  });
});

describe("below_bar card (INV-1)", () => {
  const html = renderToStaticMarkup(
    h(MatchCard, { match: m("b", "below_bar", 72), saved: false, busy: false, pending: null, error: null, onPrepare: mutate, onPass: mutate, onSave: () => {}, onDetails: () => {} }),
  );
  it("has Save and Details, the quiet label, and no Prepare or Pass", () => {
    expect(html).toContain(">Save<");
    expect(html).toContain(">Details<");
    expect(html).toContain("Under your bar");
    expect(html).not.toMatch(PREPARE);
    expect(html).not.toContain(">Pass<");
    expect(html).toContain(">72<");
  });
});

describe("Matches page with nothing above the bar (T-017.1)", () => {
  it("says what today's scoring did and lists the jobs under the bar, browse only", () => {
    state.matches = [m("b", "below_bar", 72), m("c", "below_bar", 64)];
    state.summary = summary();
    const html = page();
    expect(html).toContain("Kairos scored 20 jobs today. The best was 72, under your fit bar of 85.");
    expect(html).toContain("That is your plan&#x27;s limit of 20 a day. More jobs are scored after 00:00 UTC.");
    expect(html).toMatch(/href="\/profile"[^>]*>Confirm your facts <span[^>]*>· 29 waiting<\/span>/);
    expect(html).toMatch(/href="\/preferences"[^>]*>Change fit bar</);
    expect(html).toContain("Under your fit bar of 85");
    expect(html).toContain("Engineer b");
    expect(html).toContain("Engineer c");
    expect(html).not.toMatch(PREPARE);
    expect(html).not.toContain(">Pass<");
    expect(html).not.toContain("still <span");
  });

  it("puts matches above the bar first, with Prepare, then the divider and the browse-only rest", () => {
    state.matches = [m("a", "new", 90), m("b", "below_bar", 72)];
    state.summary = summary();
    const html = page();
    expect(html.indexOf("Engineer a")).toBeLessThan(html.indexOf("Under your fit bar of 85"));
    expect(html.indexOf("Under your fit bar of 85")).toBeLessThan(html.indexOf("Engineer b"));
    expect(html.match(/>Prepare application</g)).toHaveLength(1);
    expect(html).not.toContain("Kairos scored"); // the numbers line only explains an empty feed
  });

  it("counts only actionable matches in the tab and the jobs line; the divider carries the below-bar count (T-017.1b)", () => {
    state.matches = [m("a", "new", 90), m("b", "below_bar", 72), m("c", "below_bar", 64)];
    const html = page();
    expect(html).toMatch(/>Matches<span[^>]*>1<\/span>/);
    expect(html).toContain("1 job, best fit first");
    expect(html).toContain("Under your fit bar of 85 · 2");
  });

  it("shows no jobs line and Matches 0 when only below-bar jobs exist (the live 'Matches 20' bug)", () => {
    state.matches = Array.from({ length: 20 }, (_, i) => m(`b${i}`, "below_bar", 60 + (i % 12)));
    const html = page();
    expect(html).toMatch(/>Matches<span[^>]*>0<\/span>/);
    expect(html).not.toMatch(/\d+ jobs?, best fit first/);
    expect(html).toContain("Under your fit bar of 85 · 20");
  });

  it("keeps a new match with Prepare when 150 below_bar rows outscore it (T-017.1b)", () => {
    state.matches = [...Array.from({ length: 150 }, (_, i) => m(`b${i}`, "below_bar", 80)), m("a", "new", 70)];
    const html = page();
    expect(html).toContain("Engineer a");
    expect(html.match(/>Prepare application</g)).toHaveLength(1);
    expect(html).toMatch(/>Matches<span[^>]*>1<\/span>/);
  });

  it("keeps the collecting state when nothing was scored today and nothing is under the bar", () => {
    state.summary = summary({ scoredToday: 0, bestBelowBar: null, capReached: false });
    const html = page();
    expect(html).toContain("collecting jobs");
    expect(html).not.toContain("Kairos scored");
  });
});

describe("scoredTodayText", () => {
  it("is null with nothing scored or no summary", () => {
    expect(scoredTodayText(undefined)).toBeNull();
    expect(scoredTodayText(summary({ scoredToday: 0 }))).toBeNull();
  });
  it("leaves out the cap line under the cap, the best when none is under the bar, and the waiting count at zero", () => {
    expect(scoredTodayText(summary({ scoredToday: 1, bestBelowBar: null, capReached: false, factsWaiting: 0 }))).toEqual({ headline: "Kairos scored 1 job today.", cap: null, waiting: null });
  });
  it("never says a best score is under a bar it is not under", () => {
    expect(scoredTodayText(summary({ bestBelowBar: 80, fitBar: 75 }))!.headline).toBe("Kairos scored 20 jobs today.");
  });
});

describe("feedSections (composable for T-017.2.5)", () => {
  it("puts the actionable feed first, then the jobs under the bar, and drops empty ones", () => {
    const rows = [m("a", "new", 90), m("b", "below_bar", 72), m("d", "skipped", 60)];
    expect(feedSections(rows, 85).map((s) => [s.id, s.heading, s.matches.map((x) => x.id)])).toEqual([
      ["fit", null, ["a"]],
      ["below", "Under your fit bar of 85 · 1", ["b"]],
    ]);
    expect(feedSections([m("b", "below_bar", 72)], null).map((s) => s.heading)).toEqual(["Under your fit bar · 1"]);
    expect(feedSections([], 85)).toEqual([]);
  });

  it("renders an extra section passed in, under the scored ones, in place of the empty states", () => {
    state.matches = [m("b", "below_bar", 72)];
    const html = renderToStaticMarkup(h(MatchList, { after: h("section", { id: "unscored" }, "Ranked jobs") }));
    expect(html.indexOf("Engineer b")).toBeLessThan(html.indexOf('id="unscored"'));
    state.matches = [];
    const empty = renderToStaticMarkup(h(MatchList, { after: h("section", { id: "unscored" }, "Ranked jobs") }));
    expect(empty).toContain('id="unscored"');
    expect(empty).not.toContain("collecting jobs");
  });
});

describe("job drawer from a below-bar card (CEO ruling T-017.1)", () => {
  const drawer = (match: Match) =>
    renderToStaticMarkup(h(JobDrawer, { match, onClose: () => {}, busy: false, pending: null, error: null, onPrepare: mutate, onPass: mutate }));

  it("offers no Prepare, Tailor or Not interested for a below_bar job, only the posting link", () => {
    const html = drawer(m("b", "below_bar", 72));
    expect(html).toContain("Engineer b");
    expect(html).toContain("View original posting");
    expect(html).toContain("Under your bar");
    expect(html).not.toMatch(PREPARE);
    expect(html).not.toMatch(/tailor/i);
    expect(html).not.toContain("Not interested");
  });

  it("still offers Prepare for a match above the bar", () => {
    expect(drawer(m("a", "new", 90))).toMatch(PREPARE);
  });
});
