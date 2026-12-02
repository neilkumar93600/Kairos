"use client";

import Link from "next/link";
import { useId } from "react";
import { usePathname } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react";
import { useMatches, type Match } from "@/hooks/use-matches";
import { FitRing } from "../matches/match-card";
import { Skeleton } from "../../shared/skeleton";
import { cn } from "@/lib/utils";
import { JobsRail } from "./jobs-rail";
import { feedOf } from "../matches/jobs-feed";

const TOP = 4;

/** New matches, best fit first; unscored ones last. */
export const topMatches = (matches: Match[], n = TOP) =>
  feedOf(matches).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, n);

/**
 * The app-wide right rail from xl (T-014; was the overview's and the jobs page's, T-012/T-013): where prepared
 * applications stand and the best new matches. Mounted once by the dashboard layout, so it keeps its place and its
 * data between pages. Below xl the overview stacks it under its own column (T-016.6), so it can mount twice.
 */
export function AppRail({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-6", className)}>
      <JobsRail />
      <TopMatches />
      {/* T-015: the assistant chat mounts here, at the rail's foot. Nothing renders until it ships. */}
    </div>
  );
}

function TopMatches() {
  const { data: matches, error } = useMatches();
  const heading = useId(); // two copies can be in the DOM (overview below xl), so no fixed id
  const top = matches ? topMatches(matches) : [];
  return (
    <section aria-labelledby={heading} className="glass-panel flex flex-col rounded-card p-2">
      <Link
        href="/matches"
        className="group flex items-center justify-between gap-3 rounded-input p-3 transition-colors duration-300 ease-out hover:bg-sunk/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
      >
        <h2 id={heading} className="text-sm font-medium text-ink">
          Top matches
        </h2>
        <span className="flex items-center gap-1 text-sm text-faint">
          See all
          <CaretRight aria-hidden size={14} weight="light" className="text-icon" />
        </span>
      </Link>
      {error ? (
        <p className="px-3 pb-3 text-sm text-body">Could not load matches.</p>
      ) : !matches ? (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : top.length === 0 ? (
        <p className="px-3 pb-3 text-sm text-faint">New jobs that pass your fit bar show up here, best fit first.</p>
      ) : (
        <ul>
          {top.map((m) => (
            <li key={m.id} className="border-t border-line">
              <Link
                href="/matches"
                className="flex items-center gap-3 rounded-input p-3 transition-colors duration-300 ease-out hover:bg-sunk/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
              >
                {m.score !== null ? <FitRing score={m.score} size={40} /> : null}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm text-ink">{m.job.title}</span>
                  <span className="truncate text-sm text-faint">{m.company.name}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Workspace pages whose own split view needs the full width (the queue's list and editor, the resume editor and
 * tailoring). At 1280 the rail squeezed them into unreadable columns (T-014 screenshots), so it steps aside there.
 */
export const RAIL_FREE = ["/queue", "/resume"];
export const railShown = (pathname: string) => !RAIL_FREE.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The rail's column in the dashboard layout, from xl, on every page but the workspaces. */
export function AppRailAside() {
  const pathname = usePathname();
  if (!railShown(pathname)) return null;
  return (
    <aside aria-label="Applications and top matches" className="w-80 shrink-0 max-xl:hidden xl:sticky xl:top-[calc(var(--app-header-h)+1rem)]">
      <AppRail />
    </aside>
  );
}
