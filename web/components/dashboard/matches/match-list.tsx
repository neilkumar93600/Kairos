"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { CaretDown, ListBullets, MagnifyingGlass, Plus, SlidersHorizontal, SquaresFour, X } from "@phosphor-icons/react";
import { useMatchActions, useMatches, useMatchesSummary, useSavedJobIds, type Match } from "@/hooks/use-matches";
import { useProfile } from "@/hooks/use-profile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { postFans } from "@/content/blog-meta";
import { queueRefusal } from "@/lib/queue-outcome";
import { cn } from "@/lib/utils";
import { Button, ButtonLink } from "../../shared/button";
import { EmptyEm, EmptyState } from "../../shared/empty-state";
import { ErrorNote } from "../../shared/error-note";
import { Skeleton } from "../../shared/skeleton";
import { GateArt } from "../queue/empty-art";
import { apiMessage, inlineLink } from "../queue/send-controls";
import { JobDrawer } from "./job-drawer";
import { JobUrlImport } from "./job-url-import";
import { MatchCard, type CardAction } from "./match-card";
import { actionable, belowBarOf, feedSections, FILTER_KEYS, FILTER_LABEL, feedOf, NO_FILTERS, optionsFor, passes, searchHit, SORTS, sortFeed, type FilterKey, type FilterOption, type Filters } from "./jobs-feed";
import { ScoredToday, scoredTodayText } from "./scored-today";

const ring = "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink";
const chip = `inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-pill border px-4 text-sm font-medium whitespace-nowrap transition-colors duration-300 ease-out ${ring}`;
const chipOff = "border-rule bg-surface text-ink hover:bg-sunk";
const chipOn = "border-ink bg-sunk text-ink";

/** What a filter needs from GET /matches before it can work, said in the All filters sheet while it is missing. */
const MISSING: Record<FilterKey | "experience", string> = {
  where: "",
  work: "",
  level: "Not available yet: your matches do not include the posting's level.",
  pay: "Not available yet: your matches do not include pay.",
  visa: "Not available yet: your matches do not include what the posting says about sponsorship.",
  experience: "Not available yet: your matches do not include years of experience.",
};

/** URL search params as page state; "all" removes a key. */
function useSearchState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const get = (k: string) => params.get(k) ?? "all";
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === "all") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return [get, set] as const;
}

/**
 * The Matches page body. `after` is one more section under the scored ones (T-017.2.5's ranked unscored jobs); pass it
 * only when it has rows, since it replaces the empty states.
 */
export function MatchList({ after }: { after?: ReactNode }) {
  return (
    <Suspense fallback={<MatchListSkeleton />}>
      <Matches after={after} />
    </Suspense>
  );
}

/** A section heading as a Deep Ash label running into a hairline. */
function SectionDivider({ id, first, children }: { id: string; first: boolean; children: ReactNode }) {
  return (
    <h2 id={id} className={cn("flex items-center gap-3 text-sm font-medium text-faint", !first && "pt-4")}>
      {children}
      <span aria-hidden className="h-px flex-1 bg-line" />
    </h2>
  );
}

type Notice = { kind: CardAction; match: Match; refusal?: string | null };

function Matches({ after }: { after?: ReactNode }) {
  // Two queries (T-017.1b): the plain feed always loads every actionable match; the below-bar list is its own first page,
  // so 100 higher-scoring below_bar rows can never push a "new" match off the page.
  const { data, isLoading, error, refetch } = useMatches();
  const browse = useMatches({ belowBar: true });
  const summary = useMatchesSummary();
  const fitBar = useProfile().data?.preferences?.fitThreshold ?? summary.data?.fitBar ?? null;
  const saved = useSavedJobIds();
  const { queue, skip, save } = useMatchActions();
  const [get, set] = useSearchState();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<{ url: string } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [allOpen, setAllOpen] = useState(false);

  if (isLoading) return <MatchListSkeleton />;

  // Above the bar first, as the server orders them, then the jobs under it to browse (T-017.1). Filters, search and
  // Saved cover both; only the first group can be prepared (feedOf is the INV-1 fence, MatchCard enforces it too).
  const feed = feedOf(data ?? []);
  // The below-bar section is optional: while it loads or if it fails, the page is the feed alone.
  const pool = [...feed, ...belowBarOf(browse.data ?? [])];
  const today = feed.length === 0 ? scoredTodayText(summary.data) : null;
  const savedIds = saved.data ?? new Set<string>();
  // Saved shows only when the tracker answered; Passed has no list endpoint yet, so it is not offered (T-012 FOUND).
  const tab = saved.isSuccess && get("tab") === "saved" ? "saved" : "all";
  const sort = SORTS.some((s) => s.value === get("sort")) ? get("sort") : "best";
  const view = get("view") === "list" ? "list" : "grid";
  // A URL value the feed has no option for reads as "all", so a stale link never hides everything.
  const filters = Object.fromEntries(
    FILTER_KEYS.map((k) => [k, optionsFor(k, pool, NO_FILTERS).some((o) => o.value === get(k)) ? get(k) : "all"]),
  ) as Filters;
  const options = Object.fromEntries(FILTER_KEYS.map((k) => [k, optionsFor(k, pool, filters)])) as Record<FilterKey, FilterOption[]>;
  const isLink = /^https?:\/\//i.test(q.trim());
  const inTab = tab === "saved" ? pool.filter((m) => savedIds.has(m.job.id)) : pool;
  const shown = sortFeed(
    inTab.filter((m) => passes(m, filters) && (isLink || searchHit(m, q))),
    sort,
  );
  const fitShown = shown.filter(actionable).length;
  const active = FILTER_KEYS.filter((k) => filters[k] !== "all");
  const narrowed = active.length > 0 || (!isLink && q.trim() !== "");
  const clearFilters = () => {
    setQ("");
    set(Object.fromEntries(FILTER_KEYS.map((k) => [k, "all"])));
  };

  const busy = queue.isPending || skip.isPending;
  const pendingFor = (id: string): CardAction | null =>
    queue.isPending && queue.variables === id ? "prepare" : skip.isPending && skip.variables === id ? "pass" : save.isPending && save.variables === id ? "save" : null;
  const errorFor = (id: string) =>
    queue.isError && queue.variables === id
      ? apiMessage(queue.error, "Could not prepare this application. Try again.")
      : skip.isError && skip.variables === id
        ? apiMessage(skip.error, "Could not pass on this job. Try again.")
        : save.isError && save.variables === id
          ? apiMessage(save.error, "Could not save this job. Try again.")
          : null;
  // A below_bar job has no Prepare or Pass control; refuse here too, so no path can queue one (INV-1).
  const prepare = (m: Match) => actionable(m) && queue.mutate(m.id, { onSuccess: (r) => setNotice({ kind: "prepare", match: m, refusal: queueRefusal(r, m.company.name) }) });
  const pass = (m: Match) => actionable(m) && skip.mutate(m.id, { onSuccess: () => setNotice({ kind: "pass", match: m }) });
  const open = pool.find((m) => m.id === openId) ?? null;
  const cards = (list: Match[]) => (
    <ul className={cn("grid grid-cols-1 gap-4", view === "grid" && "xl:grid-cols-2")}>
      {list.map((m) => (
        <MatchCard
          key={m.id}
          match={m}
          saved={savedIds.has(m.job.id)}
          busy={busy}
          pending={pendingFor(m.id)}
          error={errorFor(m.id)}
          onPrepare={() => prepare(m)}
          onPass={() => pass(m)}
          onSave={() => save.mutate(m.id, { onSuccess: () => setNotice({ kind: "save", match: m }) })}
          onDetails={() => setOpenId(m.id)}
        />
      ))}
    </ul>
  );

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLink) setAdding({ url: q.trim() });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Tabs, search and Add your own job */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        {saved.isSuccess ? (
          <div role="group" aria-label="Show" className="glass-panel flex shrink-0 gap-1 self-start rounded-pill p-1">
            {[
              // Matches counts actionable matches only; the below-bar count is in its divider (T-017.1b). Saved counts every
              // saved job its list shows, under the bar too, so the number matches what the tab opens.
              { value: "all", label: "Matches", n: feed.length },
              { value: "saved", label: "Saved", n: pool.filter((m) => savedIds.has(m.job.id)).length },
            ].map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={tab === t.value}
                onClick={() => set({ tab: t.value })}
                className={cn("inline-flex h-9 cursor-pointer items-center gap-2 rounded-pill px-4 text-sm font-medium transition-colors duration-300 ease-out", ring, tab === t.value ? "bg-action text-on-action" : "text-ink hover:bg-sunk")}
              >
                {t.label}
                <span className={cn("tabular-nums", tab === t.value ? "text-on-action/70" : "text-faint")}>{t.n}</span>
              </button>
            ))}
          </div>
        ) : null}
        {/* Search and Add share one row on phones too, so the header does not fill the first screen (T-016 #9). */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <form role="search" onSubmit={search} className="relative min-w-0 flex-1">
            <label htmlFor="jobs-q" className="sr-only">
              Search your matches, or paste a job link to add it
            </label>
            <MagnifyingGlass aria-hidden size={18} weight="light" className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-icon" />
            <input
              id="jobs-q"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search jobs or paste a link"
              autoComplete="off"
              className={`h-11 w-full rounded-pill border border-rule bg-surface pr-4 pl-11 text-[15px] text-ink placeholder:text-faint ${ring} focus-visible:outline-offset-2`}
            />
          </form>
          <Button variant="secondary" aria-expanded={adding !== null} onClick={() => setAdding((a) => (a ? null : { url: "" }))} className="shrink-0 max-sm:w-11 max-sm:px-0">
            <Plus aria-hidden size={16} weight="light" />
            {/* Icon only on phones, so the search placeholder is not cut off; the name stays for screen readers. */}
            <span className="max-sm:sr-only">Add your own job</span>
          </Button>
        </div>
      </div>
      {isLink && !adding ? (
        <p className="-mt-2 text-sm text-body">
          That looks like a job link. Press Enter to add it, or use{" "}
          <button type="button" onClick={() => setAdding({ url: q.trim() })} className={`${inlineLink} cursor-pointer`}>
            Add your own job
          </button>
          .
        </p>
      ) : null}
      {adding ? <JobUrlImport key={adding.url} initialUrl={adding.url} /> : null}

      {error ? (
        <ErrorNote error={error} onRetry={() => refetch()} />
      ) : (
        <>
          {/* Filter chips, sort and view */}
          {pool.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Filter matches" className="flex flex-wrap items-center gap-2">
                {FILTER_KEYS.filter((k) => options[k].length > (k === "visa" ? 0 : 1) || filters[k] !== "all").map((k) =>
                  k === "visa" ? (
                    <button key={k} type="button" aria-pressed={filters.visa !== "all"} onClick={() => set({ visa: filters.visa === "all" ? "on" : "all" })} className={cn(chip, filters.visa !== "all" ? chipOn : chipOff)}>
                      {FILTER_LABEL.visa}
                    </button>
                  ) : (
                    <ChipMenu key={k} label={FILTER_LABEL[k]} options={options[k]} current={filters[k]} onChange={(v) => set({ [k]: v })} />
                  ),
                )}
                <button type="button" onClick={() => setAllOpen(true)} aria-haspopup="dialog" className={cn(chip, chipOff)}>
                  <SlidersHorizontal aria-hidden size={16} weight="light" className="text-icon" />
                  All filters
                </button>
                {narrowed ? (
                  <button type="button" onClick={clearFilters} className={cn(chip, "border-transparent text-ink underline-offset-4 hover:underline")}>
                    <X aria-hidden size={16} weight="light" className="text-icon" />
                    Clear all
                  </button>
                ) : null}
              </div>
              <div className="flex items-center gap-2 sm:ml-auto">
                <ChipMenu label="Sort" options={SORTS.map((s) => ({ ...s, count: -1 }))} current={sort} onChange={(v) => set({ sort: v === "best" ? "all" : v })} showAll={false} />
                {/* Below xl the cards are one column either way, so the toggle would do nothing there. */}
                <div role="group" aria-label="Layout" className="flex rounded-pill max-xl:hidden border border-rule bg-surface p-0.5">
                  {(
                    [
                      ["grid", "Grid", SquaresFour],
                      ["list", "List", ListBullets],
                    ] as const
                  ).map(([v, label, Icon]) => (
                    <button
                      key={v}
                      type="button"
                      aria-label={label}
                      aria-pressed={view === v}
                      onClick={() => set({ view: v === "grid" ? "all" : v })}
                      className={cn("flex size-10 cursor-pointer items-center justify-center rounded-pill transition-colors duration-300 ease-out", ring, view === v ? "bg-sunk text-ink" : "text-icon hover:bg-sunk/60")}
                    >
                      <Icon aria-hidden size={18} weight={view === v ? "regular" : "light"} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          <Following />

          <p role="status" className={notice ? "glass-panel rounded-card px-5 py-3 text-sm text-ink" : "sr-only"}>
            {notice ? <NoticeText notice={notice} /> : null}
          </p>

          <div className="grid items-start gap-6">
            <div className="flex min-w-0 flex-col gap-4">
              {/* Nothing above the bar: what today's scoring did, with the two ways out (T-017.1). */}
              {today && tab === "all" ? <ScoredToday text={today} /> : null}
              {shown.length ? (
                <>
                  {fitShown ? (
                    <p className="text-sm text-faint" aria-live="polite">
                      {fitShown} {fitShown === 1 ? "job" : "jobs"}
                      {sort === "best" ? ", best fit first" : ", newest first"}
                    </p>
                  ) : null}
                  {feedSections(shown, fitBar).map((s, i) => (
                    <section key={s.id} aria-labelledby={`feed-${s.id}`} className="flex flex-col gap-4">
                      {s.heading === null ? (
                        <h2 id={`feed-${s.id}`} className="sr-only">
                          {tab === "saved" ? "Saved jobs" : "Matches"}
                        </h2>
                      ) : (
                        <SectionDivider id={`feed-${s.id}`} first={i === 0}>
                          {s.heading}
                        </SectionDivider>
                      )}
                      {cards(s.matches)}
                    </section>
                  ))}
                </>
              ) : null}
              {/* A later section (T-017.2.5: unscored jobs, ranked) comes in through props, under the scored ones. */}
              {after}
              {shown.length || after ? null : narrowed && inTab.length ? (
                <div className="glass-panel flex flex-col items-start gap-2 rounded-card p-6">
                  <p className="text-ink">No jobs match this search and these filters.</p>
                  <button type="button" onClick={clearFilters} className={`min-h-11 cursor-pointer rounded-pill px-1 text-sm text-ink underline underline-offset-4 ${ring}`}>
                    Clear all
                  </button>
                </div>
              ) : tab === "saved" ? (
                <EmptyState title={<>Nothing <EmptyEm>saved</EmptyEm> yet</>} body="Save a match to keep it here while you decide. Saved jobs stay in your matches too." />
              ) : today ? null : (
                <EmptyState
                  icon={GateArt}
                  large
                  title={<>We are still <EmptyEm>collecting jobs</EmptyEm></>}
                  body="Kairos is reading company job boards and checking each new posting against your rules. Jobs that clear your fit bar show up here, best fit first. Found one yourself? Add its link above."
                  action={<ButtonLink href="/preferences">Review your rules</ButtonLink>}
                  fan={postFans.setup}
                />
              )}
            </div>
          </div>
        </>
      )}

      <JobDrawer
        match={open}
        onClose={() => setOpenId(null)}
        busy={busy}
        pending={open ? pendingFor(open.id) : null}
        error={open ? errorFor(open.id) : null}
        onPrepare={() => open && prepare(open)}
        onPass={() => open && pass(open)}
      />

      <Sheet open={allOpen} onOpenChange={setAllOpen}>
        <SheetContent side="right" showCloseButton={false} className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[26rem]">
          <div className="flex items-center justify-between gap-4 border-b border-line p-5">
            <SheetTitle className="text-xl font-medium tracking-[-0.02em] text-ink">All filters</SheetTitle>
            <SheetClose aria-label="Close filters" className={`flex size-11 cursor-pointer items-center justify-center rounded-pill text-icon hover:bg-sunk ${ring}`}>
              <X aria-hidden size={20} weight="light" />
            </SheetClose>
          </div>
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
            {[...FILTER_KEYS, "experience" as const].map((k) => {
              const opts = k === "experience" ? [] : options[k];
              const id = `all-${k}`;
              return (
                <div key={k} className="flex flex-col gap-1.5">
                  <label htmlFor={id} className="text-sm font-medium text-ink">
                    {k === "experience" ? "Experience" : FILTER_LABEL[k]}
                  </label>
                  {opts.length && k !== "experience" ? (
                    <select
                      id={id}
                      value={filters[k]}
                      onChange={(e) => set({ [k]: e.target.value })}
                      className={`h-11 w-full rounded-input border border-rule bg-surface px-3 text-[15px] text-ink ${ring}`}
                    >
                      <option value="all">{k === "visa" ? "Show all postings" : "Any"}</option>
                      {opts.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label} ({o.count})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p id={id} className="text-sm text-faint">
                      {MISSING[k]}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button variant="ghost" onClick={clearFilters} disabled={!narrowed}>
              Clear all
            </Button>
            <SheetClose render={<Button />}>Show {shown.length} {shown.length === 1 ? "job" : "jobs"}</SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function NoticeText({ notice }: { notice: Notice }) {
  const { match: m } = notice;
  if (notice.refusal) return <>{notice.refusal}</>;
  if (notice.kind === "prepare")
    return (
      <>
        Preparing an application for {m.job.title} at {m.company.name}. It appears in your{" "}
        <Link href="/queue" className={inlineLink}>
          review queue
        </Link>{" "}
        when tailoring finishes. Nothing is sent until you approve it.
      </>
    );
  if (notice.kind === "save") return <>Saved {m.job.title} at {m.company.name}.</>;
  return <>Passed on {m.job.title} at {m.company.name}. It will not come back to your matches.</>;
}

/** What the feed follows, from the user's own rules, with the way to change them. */
function Following() {
  const prefs = useProfile().data?.preferences;
  const parts = prefs
    ? [prefs.roles.join(", "), prefs.locations.length ? prefs.locations.join(", ") : "any location", prefs.remoteOk ? "remote OK" : null, `fit bar ${prefs.fitThreshold}`].filter(Boolean)
    : null;
  return (
    <p className="text-sm text-body">
      {parts ? (
        <>
          Matching your confirmed facts against <span className="text-ink">{parts.join(" · ")}</span>.{" "}
        </>
      ) : (
        <>Matching your confirmed facts against the rules in your preferences. </>
      )}
      <Link href="/preferences" className={`${inlineLink} inline-flex min-h-11 items-center sm:min-h-0`}>
        Change
      </Link>
    </p>
  );
}

/** A filter as a pill that opens its values with counts. Bone with an Ink edge while set. */
function ChipMenu({ label, options, current, onChange, showAll = true }: { label: string; options: FilterOption[]; current: string; onChange: (v: string) => void; showAll?: boolean }) {
  const chosen = options.find((o) => o.value === current);
  const on = showAll && current !== "all";
  const item = "min-h-11 rounded-lg px-3 text-sm";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(chip, on ? chipOn : chipOff, "max-w-[16rem]")}>
        <span className="truncate">
          {label}
          {chosen && (on || !showAll) ? <span className="font-normal">: {chosen.label}</span> : null}
        </span>
        <CaretDown aria-hidden size={14} weight="light" className="shrink-0 text-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="max-h-[min(24rem,60dvh)] w-auto min-w-[max(14rem,var(--anchor-width))] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-card p-2">
        <DropdownMenuRadioGroup value={current} onValueChange={(v) => onChange(String(v))}>
          {showAll ? (
            <DropdownMenuRadioItem value="all" closeOnClick className={item}>
              <span className="flex-1">Any</span>
            </DropdownMenuRadioItem>
          ) : null}
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick className={`${item} gap-3 pr-9`}>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.count >= 0 ? <span className="text-faint tabular-nums">{o.count}</span> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Same frame as the loaded page: toolbar, chips, then cards beside the rail. */
function MatchListSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Loading matches</span>
      <div className="flex flex-col gap-3 md:flex-row">
        <Skeleton className="h-11 w-44 rounded-pill" />
        <Skeleton className="h-11 flex-1 rounded-pill" />
        <Skeleton className="h-11 w-44 rounded-pill" />
      </div>
      <div className="flex flex-wrap gap-2">
        {["w-24", "w-28", "w-28"].map((w, i) => (
          <Skeleton key={i} className={`h-11 rounded-pill ${w}`} />
        ))}
      </div>
      <div className="grid gap-6">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="glass-panel flex flex-col gap-4 rounded-card p-6">
              <div className="flex justify-between gap-4">
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-6 w-3/5" />
                  <Skeleton className="h-4 w-1/3" />
                </div>
                <Skeleton className="size-13 rounded-full" />
              </div>
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-11 w-full rounded-pill" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
