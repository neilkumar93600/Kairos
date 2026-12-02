import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const post = vi.fn((path: string, body?: unknown) => Promise.resolve({ path, body }));
vi.mock("@/lib/api", () => ({ post: (path: string, body?: unknown) => post(path, body), api: vi.fn() }));

import { prepareApplication, type Match } from "@/hooks/use-matches";
import { MatchCard } from "@/components/dashboard/matches/match-card";
import { feedOf, NO_FILTERS, optionsFor, passes, searchHit, sortFeed } from "@/components/dashboard/matches/jobs-feed";

const m = (id: string, over: Partial<Match> = {}, job: Partial<Match["job"]> = {}): Match => ({
  id,
  score: 80,
  reasons: ["Title matches your target roles", "Remote friendly", "4 of 5 required skills are in your confirmed facts"],
  status: "new",
  createdAt: "2026-12-01T00:00:00.000Z",
  job: { id: `job-${id}`, title: `Engineer ${id}`, location: "New York, NY", remote: false, applyUrl: "https://example.com/j", firstSeenAt: "2026-12-01T00:00:00.000Z", ...job },
  company: { name: `Company ${id}`, ats: "lever" },
  ...over,
});

const card = (match: Match) =>
  renderToStaticMarkup(
    createElement(MatchCard, { match, saved: false, busy: false, pending: null, error: null, onPrepare: () => {}, onPass: () => {}, onSave: () => {}, onDetails: () => {} }),
  );

describe("jobs page feed (INV-1)", () => {
  const rows = [m("a"), m("b", { status: "below_bar", score: 40 }), m("c", { status: "skipped" }), m("d", { status: "queued" }), m("e", { score: null }), m("f", { status: "expired" })];

  it("keeps only new, scored matches", () => {
    expect(feedOf(rows).map((r) => r.id)).toEqual(["a"]);
  });

  it("never renders a below_bar match", () => {
    const html = feedOf(rows).map(card).join("");
    expect(html).toContain("Engineer a");
    for (const id of ["b", "c", "d", "e", "f"]) expect(html).not.toContain(`Engineer ${id}<`);
  });
});

describe("match card (INV-3)", () => {
  const html = card(m("a", { score: 91 }));

  it("offers Prepare application, never a send or apply", () => {
    expect(html).toContain("Prepare application");
    expect(html).not.toMatch(/apply now|approve|submit/i);
  });

  it("primary action is a plain button outside any form", () => {
    expect(html).not.toContain("<form");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Prepare application<\/button>/);
  });

  it("shows the score and only the top two fit reasons", () => {
    expect(html).toContain(">91<");
    expect(html).toContain("Title matches your target roles");
    expect(html).toContain("Remote friendly");
    expect(html).not.toContain("4 of 5 required skills");
    expect(html).toContain("+1 more in details");
  });

  it("Prepare application only drafts: it posts to the queue route and nothing else", async () => {
    post.mockClear();
    await prepareApplication("m1");
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/matches/m1/queue", undefined);
  });
});

describe("filters", () => {
  const feed = [
    m("ny", {}, { location: "New York, NY", remote: false, firstSeenAt: "2026-11-20T00:00:00.000Z" }),
    m("rem", {}, { location: "Remote, US", remote: true, firstSeenAt: "2026-12-01T00:00:00.000Z" }),
    m("rem2", {}, { location: "Remote, US", remote: true, firstSeenAt: "2026-11-25T00:00:00.000Z" }),
  ];

  it("filters by where and workplace, with counts under the other filters", () => {
    expect(feed.filter((r) => passes(r, { ...NO_FILTERS, where: "Remote, US" })).map((r) => r.id)).toEqual(["rem", "rem2"]);
    expect(feed.filter((r) => passes(r, { ...NO_FILTERS, work: "onsite" })).map((r) => r.id)).toEqual(["ny"]);
    const work = optionsFor("work", feed, { ...NO_FILTERS, where: "New York, NY" });
    expect(work.find((o) => o.value === "onsite")?.count).toBe(1);
    expect(work.find((o) => o.value === "remote")?.count).toBe(0);
  });

  it("offers no level, pay or visa filter while the feed has no data for them", () => {
    expect(optionsFor("level", feed, NO_FILTERS)).toEqual([]);
    expect(optionsFor("pay", feed, NO_FILTERS)).toEqual([]);
    expect(optionsFor("visa", feed, NO_FILTERS)).toEqual([]);
  });

  it("turns level, pay and visa on once the feed carries them", () => {
    const rich = [
      m("s", {}, { seniorityHint: "senior", salaryMinUsd: 160_000, salaryMaxUsd: 190_000, sponsorshipHint: "no_sponsorship" }),
      m("e", {}, { seniorityHint: "entry", salaryMinUsd: 90_000, salaryMaxUsd: null, sponsorshipHint: null }),
    ];
    expect(optionsFor("level", rich, NO_FILTERS).map((o) => o.value)).toEqual(["entry", "senior"]);
    expect(rich.filter((r) => passes(r, { ...NO_FILTERS, pay: "150" })).map((r) => r.id)).toEqual(["s"]);
    // Visa on hides only postings that say they do not sponsor; silence stays.
    expect(rich.filter((r) => passes(r, { ...NO_FILTERS, visa: "on" })).map((r) => r.id)).toEqual(["e"]);
  });

  it("searches title, company and place, and sorts newest first on request", () => {
    expect(feed.filter((r) => searchHit(r, "company rem")).map((r) => r.id)).toEqual(["rem", "rem2"]);
    expect(feed.filter((r) => searchHit(r, "new york")).map((r) => r.id)).toEqual(["ny"]);
    expect(sortFeed(feed, "new").map((r) => r.id)).toEqual(["rem", "rem2", "ny"]);
    expect(sortFeed(feed, "best")).toBe(feed);
  });
});
