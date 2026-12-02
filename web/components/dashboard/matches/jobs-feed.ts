import type { Match } from "@/hooks/use-matches";

/**
 * INV-1, second fence: the page renders only matches the server left as "new" (passed the fit gate, scored). GET /matches
 * already returns only those; a below_bar, skipped, queued or expired row never reaches a card even if one slips in.
 * The fit bar itself is the server's rule, so nothing here compares scores to a threshold.
 */
export const feedOf = (all: Match[]) => all.filter((m) => m.status === "new" && m.score !== null);

/**
 * Scored jobs under the user's bar (T-017.1), to browse only: Details and Save, never Prepare or Pass. MatchCard and the
 * drawer drop those controls for any status but "new" on their own, so this list can never start a draft (INV-1).
 */
export const belowBarOf = (all: Match[]) => all.filter((m) => m.status === "below_bar" && m.score !== null);

/** Only a "new" match can be prepared or passed; everything else is browse-only. */
export const actionable = (m: Match) => m.status === "new";

/** One group of cards on the page; `heading` null means the page's own (screen-reader) heading. */
export interface FeedSection {
  id: string;
  heading: string | null;
  matches: Match[];
}

/**
 * Splits a sorted, filtered list into the page's sections, empty ones dropped: the actionable feed (feedOf), then the
 * browse-only jobs under the bar (belowBarOf). Rows of any other status are in neither.
 */
export const feedSections = (shown: Match[], fitBar: number | null): FeedSection[] => {
  const below = belowBarOf(shown);
  // The below-bar count lives only in its divider; the page's tab and job counts are actionable matches (T-017.1b).
  const bar = fitBar !== null ? `Under your fit bar of ${fitBar}` : "Under your fit bar";
  return [
    { id: "fit", heading: null, matches: feedOf(shown) },
    { id: "below", heading: `${bar} · ${below.length}`, matches: below },
  ].filter((s) => s.matches.length > 0);
};

export const FILTER_KEYS = ["where", "level", "work", "pay", "visa"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Record<FilterKey, string>;
export const NO_FILTERS: Filters = { where: "all", level: "all", work: "all", pay: "all", visa: "all" };

export const FILTER_LABEL: Record<FilterKey, string> = { where: "Where", level: "Level", work: "Workplace", pay: "Pay", visa: "Needs visa sponsorship" };

const LEVELS: Record<string, string> = { intern: "Internship", entry: "Entry level", mid: "Mid level", senior: "Senior", staff_plus: "Staff and above", manager: "Manager" };
const WORK: Record<string, string> = { remote: "Remote", onsite: "On-site or hybrid" };
const PAY = [100, 150, 200].map((k) => ({ value: String(k), label: `$${k}k or more` }));

const whereOf = (m: Match) => m.job.location?.trim() || "Location not listed";
// A location that says Remote counts too: some boards leave the remote flag off and write it in the location.
const workOf = (m: Match) => (m.job.remote || /remote/i.test(m.job.location ?? "") ? "remote" : "onsite");
const payTop = (m: Match) => m.job.salaryMaxUsd ?? m.job.salaryMinUsd ?? null;

const TEST: Record<FilterKey, (m: Match, v: string) => boolean> = {
  where: (m, v) => whereOf(m) === v,
  level: (m, v) => m.job.seniorityHint === v,
  work: (m, v) => workOf(m) === v,
  pay: (m, v) => (payTop(m) ?? -1) >= Number(v) * 1000,
  // On: drop postings that say they do not sponsor. A posting that says nothing stays, since silence is not a no.
  visa: (m) => m.job.sponsorshipHint !== "no_sponsorship",
};

/** True when `m` passes every filter but `skip` (so a menu's counts show what picking that value would leave). */
export const passes = (m: Match, f: Filters, skip?: FilterKey) => FILTER_KEYS.every((k) => k === skip || f[k] === "all" || TEST[k](m, f[k]));

/** Title, company or location contains the text, any case. */
export const searchHit = (m: Match, q: string) => {
  const t = q.trim().toLowerCase();
  return !t || [m.job.title, m.company.name, m.job.location ?? ""].some((s) => s.toLowerCase().includes(t));
};

export interface FilterOption {
  value: string;
  label: string;
  count: number;
}

/**
 * The values a filter can take over the loaded feed, each with its count under the other filters. Empty when the feed
 * carries no data for it (Level, Pay and visa until GET /matches sends those fields): the page then says so instead of
 * offering a filter that would hide everything.
 */
export function optionsFor(key: FilterKey, feed: Match[], f: Filters): FilterOption[] {
  const pool = feed.filter((m) => passes(m, f, key));
  const count = (v: string) => pool.filter((m) => TEST[key](m, v)).length;
  switch (key) {
    case "where": {
      const seen = [...new Set(feed.map(whereOf))].sort((a, b) => a.localeCompare(b));
      return seen.map((v) => ({ value: v, label: v, count: count(v) }));
    }
    case "level":
      return Object.entries(LEVELS)
        .filter(([v]) => feed.some((m) => m.job.seniorityHint === v))
        .map(([value, label]) => ({ value, label, count: count(value) }));
    case "work":
      return Object.entries(WORK)
        .filter(([v]) => feed.some((m) => workOf(m) === v))
        .map(([value, label]) => ({ value, label, count: count(value) }));
    case "pay":
      return feed.some((m) => payTop(m) !== null) ? PAY.map((o) => ({ ...o, count: count(o.value) })) : [];
    case "visa":
      return feed.some((m) => m.job.sponsorshipHint !== undefined) ? [{ value: "on", label: "Hide postings that do not sponsor", count: count("on") }] : [];
  }
}

export const SORTS = [
  { value: "best", label: "Best fit" },
  { value: "new", label: "Newest" },
] as const;

/** "best" keeps the server's order (fit score, then newest). */
export const sortFeed = (list: Match[], sort: string) =>
  sort === "new" ? [...list].sort((a, b) => b.job.firstSeenAt.localeCompare(a.job.firstSeenAt)) : list;

export const levelLabel = (v: string | null | undefined) => (v ? LEVELS[v] ?? null : null);
export const workLabel = (m: Match) => WORK[workOf(m)]!;

export const payLabel = (m: Match) => {
  const k = (n: number) => `$${Math.round(n / 1000)}k`;
  const { salaryMinUsd: lo, salaryMaxUsd: hi } = m.job;
  if (lo && hi) return lo === hi ? k(lo) : `${k(lo)} to ${k(hi)}`;
  if (lo) return `From ${k(lo)}`;
  if (hi) return `Up to ${k(hi)}`;
  return null;
};
