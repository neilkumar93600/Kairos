import type { MatchesSummary } from "@/hooks/use-matches";
import { ButtonLink } from "../../shared/button";

export interface ScoredTodayText {
  headline: string;
  /** Only when today's scoring cap is spent. The cap number is the server's (INV-10). */
  cap: string | null;
  /** Facts waiting to be confirmed, for the Confirm button; null when none wait. */
  waiting: string | null;
}

/**
 * What happened today when nothing cleared the bar (T-017.1), in plain numbers. Null when nothing was scored today, so
 * the caller keeps its "still collecting" state. The best score is named against the bar only when it is under it.
 */
export function scoredTodayText(s: MatchesSummary | undefined): ScoredTodayText | null {
  if (!s || s.scoredToday === 0) return null;
  const best = s.bestBelowBar !== null && s.fitBar !== null && s.bestBelowBar < s.fitBar ? ` The best was ${s.bestBelowBar}, under your fit bar of ${s.fitBar}.` : "";
  return {
    headline: `Kairos scored ${s.scoredToday} ${s.scoredToday === 1 ? "job" : "jobs"} today.${best}`,
    cap: s.capReached ? `That is your plan's limit of ${s.dailyCap} a day. More jobs are scored after 00:00 UTC.` : null,
    waiting: s.factsWaiting > 0 ? `${s.factsWaiting} waiting` : null,
  };
}

/** The two ways out: confirm facts (scores go up only from confirmed facts) and change the fit bar. */
export function ScoredTodayActions({ waiting, size }: { waiting: string | null; size?: "sm" }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      {waiting ? (
        <ButtonLink href="/profile" size={size}>
          Confirm your facts <span className="font-normal tabular-nums opacity-70">· {waiting}</span>
        </ButtonLink>
      ) : null}
      <ButtonLink href="/preferences" variant="secondary" size={size}>
        Change fit bar
      </ButtonLink>
    </div>
  );
}

/** The Matches page line above the list (or in place of it) when the feed has nothing above the bar. */
export function ScoredToday({ text }: { text: ScoredTodayText }) {
  return (
    <section aria-label="Today's scoring" className="glass-panel flex flex-col gap-4 rounded-card p-5 sm:p-6">
      <div className="flex flex-col gap-1.5">
        <p className="text-lg leading-snug font-medium tracking-[-0.015em] text-balance text-ink">{text.headline}</p>
        {text.waiting ? <p className="text-sm text-body">Kairos scores jobs only against the facts you have confirmed.</p> : null}
        {text.cap ? <p className="text-sm text-faint">{text.cap}</p> : null}
      </div>
      <ScoredTodayActions waiting={text.waiting} />
    </section>
  );
}
