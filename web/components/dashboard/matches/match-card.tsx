"use client";

import { useId } from "react";
import type { Match } from "@/hooks/use-matches";
import { formatDate, formatRelative } from "@/lib/utils";
import { Button } from "../../shared/button";
import { StatusWord } from "../../shared/status";
import { actionable } from "./jobs-feed";

export const boardLabel = (ats: string) => ats.charAt(0).toUpperCase() + ats.slice(1);

/** Fit reasons on a card; the drawer shows them all. */
export const CARD_REASONS = 2;

/**
 * The score as a ring: Bone track, Ink arc, the number in the middle. The one emphasised mark on a card, so every card
 * stays achromatic. The number is real text; the ring is decoration.
 */
export function FitRing({ score, size = 52 }: { score: number; size?: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg aria-hidden viewBox="0 0 52 52" className="absolute inset-0 size-full -rotate-90">
        <circle cx="26" cy="26" r={r} fill="none" stroke="var(--sunk)" strokeWidth="4" />
        <circle cx="26" cy="26" r={r} fill="none" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} />
      </svg>
      <span className="font-display text-base leading-none font-medium tracking-[-0.03em] text-ink tabular-nums">{score}</span>
      <span className="sr-only"> fit out of 100</span>
    </span>
  );
}

export type CardAction = "prepare" | "pass" | "save";

/**
 * One job (T-012): where and how old over the title, the fit ring, the top fit reasons (why it passed, our edge over a
 * bare number), company and board, then Save, Details and Pass with the one Espresso action, "Prepare application".
 * That makes a draft for the review queue; nothing is sent from here (INV-3). A job under the bar (T-017.1) is browse
 * only: Save, Details and a quiet "Under your bar", never Pass or Prepare, whatever the caller passes (INV-1).
 */
export function MatchCard({
  match,
  saved,
  busy,
  pending,
  error,
  onPrepare,
  onPass,
  onSave,
  onDetails,
}: {
  match: Match;
  saved: boolean;
  busy: boolean;
  pending: CardAction | null;
  error: string | null;
  onPrepare: () => void;
  onPass: () => void;
  onSave: () => void;
  onDetails: () => void;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const { job } = match;
  const reasons = match.reasons.slice(0, CARD_REASONS);
  const more = match.reasons.length - reasons.length;
  const canAct = actionable(match);

  return (
    // ponytail: up to 100 blurred cards; off-screen ones skip render. Switch to one shared panel if phones still jank.
    <li aria-labelledby={titleId} className="@container glass-panel flex min-w-0 flex-col rounded-card [content-visibility:auto] [contain-intrinsic-size:auto_280px]">
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-sm text-faint">
                {job.location ?? "Location not listed"}
                {job.remote && !/remote/i.test(job.location ?? "") ? " · Remote" : ""} ·{" "}
                <time dateTime={job.firstSeenAt} title={formatDate(job.firstSeenAt)}>
                  {formatRelative(job.firstSeenAt)}
                </time>
              </p>
              <h3 id={titleId} className="text-xl leading-tight font-medium tracking-[-0.02em] text-balance text-ink">
                {job.title}
              </h3>
              <p className="text-sm text-body">
                {match.company.name} <span className="text-faint">· {boardLabel(match.company.ats)}</span>
              </p>
            </div>
            {match.score !== null ? <FitRing score={match.score} /> : null}
          </div>

          {reasons.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-faint">{canAct ? "Why it fits" : "How it scored"}</p>
              <ul className="flex flex-col gap-1">
                {reasons.map((r, i) => (
                  // Index key: two reasons can read the same and the list never reorders.
                  <li key={i} className="flex gap-2 text-sm leading-5 text-body">
                    <span aria-hidden className="mt-2 h-px w-2.5 shrink-0 bg-rule" />
                    {r}
                  </li>
                ))}
              </ul>
              {more > 0 ? <p className="text-sm text-faint">+{more} more in details</p> : null}
            </div>
          ) : null}
      </div>

      {/* Ghost labels sit on the body text column: footer padding matches the body, the buttons pull back by their own px-3. */}
      <footer className="flex flex-wrap items-center gap-x-1 gap-y-2 border-t border-line px-5 py-3 sm:px-6">
        {saved ? (
          <StatusWord tone="neutral" className="-ml-3 min-h-11 px-3">
            Saved
          </StatusWord>
        ) : (
          <Button variant="ghost" onClick={onSave} disabled={busy} aria-describedby={titleId} className="-ml-3 px-3">
            {pending === "save" ? "Saving…" : "Save"}
          </Button>
        )}
        <Button variant="ghost" onClick={onDetails} aria-describedby={titleId} aria-haspopup="dialog" className="px-3">
          Details
        </Button>
        {canAct ? (
          <>
            <Button variant="ghost" onClick={onPass} disabled={busy} aria-describedby={titleId} className="px-3">
              {pending === "pass" ? "Passing…" : "Pass"}
            </Button>
            <Button type="button" onClick={onPrepare} disabled={busy} aria-describedby={titleId} className="w-full @md:ml-auto @md:w-auto">
              {pending === "prepare" ? "Preparing…" : "Prepare application"}
            </Button>
          </>
        ) : (
          <span className="ml-auto text-sm text-faint">Under your bar</span>
        )}
      </footer>

      {error ? (
        <p role="alert" className="border-t border-line px-5 py-3 text-sm text-bad sm:px-6">
          {error}
        </p>
      ) : null}
    </li>
  );
}
