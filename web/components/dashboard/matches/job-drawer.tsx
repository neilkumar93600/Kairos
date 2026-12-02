"use client";

import { ArrowUpRight, X } from "@phosphor-icons/react";
import type { JobFit } from "@auto-career/shared";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useJobFit } from "@/hooks/use-jobs";
import type { Match } from "@/hooks/use-matches";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatDate, formatRelative } from "@/lib/utils";
import { Button } from "../../shared/button";
import { ErrorNote } from "../../shared/error-note";
import { Skeleton } from "../../shared/skeleton";
import { StatusWord, type StatusTone } from "../../shared/status";
import { boardLabel, FitRing, type CardAction } from "./match-card";
import { actionable, levelLabel, payLabel, workLabel } from "./jobs-feed";

const REQ: Record<JobFit["requirements"][number]["status"], { label: string; tone: StatusTone }> = {
  covered: { label: "In your confirmed facts", tone: "positive" },
  unconfirmed: { label: "In a fact you have not confirmed", tone: "warn" },
  missing: { label: "Not in your facts", tone: "neutral" },
};

/**
 * Job details (T-012): a right sheet on desktop, a bottom sheet under 768 (DESIGN.md 7). Facts the feed has, the
 * deterministic requirement check (GET /jobs/:id/fit, no model call), and every fit reason. Footer: the original
 * posting, Not interested (the same as Pass) and Prepare application.
 */
export function JobDrawer({
  match,
  onClose,
  busy,
  pending,
  error,
  onPrepare,
  onPass,
}: {
  match: Match | null;
  onClose: () => void;
  busy: boolean;
  pending: CardAction | null;
  error: string | null;
  onPrepare: () => void;
  onPass: () => void;
}) {
  const mobile = useIsMobile();
  return (
    <Sheet open={match !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        side={mobile ? "bottom" : "right"}
        showCloseButton={false}
        className="gap-0 p-0 data-[side=bottom]:max-h-[90dvh] data-[side=bottom]:rounded-t-card data-[side=right]:w-full data-[side=right]:sm:max-w-[32rem]"
      >
        {match ? <Body match={match} busy={busy} pending={pending} error={error} onPrepare={onPrepare} onPass={onPass} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function Body({ match, busy, pending, error, onPrepare, onPass }: { match: Match; busy: boolean; pending: CardAction | null; error: string | null; onPrepare: () => void; onPass: () => void }) {
  const { job } = match;
  const fit = useJobFit(job.id);
  const facts: [string, string | null][] = [
    ["Location", job.location ?? "Not listed"],
    ["Workplace", workLabel(match)],
    ["Level", levelLabel(job.seniorityHint)],
    ["Pay", payLabel(match)],
    ["Team", job.department ?? null],
    ["Company", match.company.name],
    ["Job board", boardLabel(match.company.ats)],
    ["Found", `${formatRelative(job.firstSeenAt)}, ${formatDate(job.firstSeenAt)}`],
  ];

  return (
    <>
      <header className="flex items-start gap-4 border-b border-line p-5 sm:p-6">
        {match.score !== null ? <FitRing score={match.score} size={56} /> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <SheetDescription className="text-sm text-faint">
            {match.company.name} · {boardLabel(match.company.ats)}
          </SheetDescription>
          <SheetTitle className="text-xl leading-tight font-medium tracking-[-0.02em] text-balance text-ink">{job.title}</SheetTitle>
        </div>
        <SheetClose aria-label="Close details" className="-mt-2 -mr-2 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-icon transition-colors duration-300 ease-out hover:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink">
          <X aria-hidden size={20} weight="light" />
        </SheetClose>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-5 sm:p-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {facts
            .filter((f): f is [string, string] => f[1] !== null)
            .map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs text-faint">{k}</dt>
                <dd className="text-sm break-words text-ink">{v}</dd>
              </div>
            ))}
        </dl>

        <Section title={actionable(match) ? "Why it fits" : "How it scored"}>
          <ul className="flex flex-col gap-1.5">
            {match.reasons.map((r, i) => (
              <li key={i} className="flex gap-2 text-sm leading-5 text-body">
                <span aria-hidden className="mt-2 h-px w-2.5 shrink-0 bg-rule" />
                {r}
              </li>
            ))}
          </ul>
        </Section>

        {fit.isLoading ? (
          <div role="status" aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">Checking the posting&apos;s requirements against your facts</span>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : fit.error ? (
          <ErrorNote error={fit.error} onRetry={() => fit.refetch()} />
        ) : fit.data ? (
          <>
            <Section title="At a glance">
              {fit.data.fit.categories?.length ? (
                <ul className="flex flex-col gap-2">
                  {fit.data.fit.categories.map((c) => (
                    <li key={c.name} className="flex flex-col gap-0.5">
                      <span className="flex justify-between gap-4 text-sm text-ink">
                        {c.name}
                        <span className="text-faint tabular-nums">
                          {c.points} of {c.max}
                        </span>
                      </span>
                      {c.reason ? <span className="text-sm text-body">{c.reason}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-body">{fit.data.fit.basis}</p>
              )}
            </Section>

            {fit.data.fit.requirements.length ? (
              <Section title="Requirements">
                <ul className="flex flex-col divide-y divide-line">
                  {fit.data.fit.requirements.map((r) => (
                    <li key={r.id} className="flex flex-col gap-1 py-2.5 first:pt-0">
                      <span className="text-sm text-ink">{r.text}</span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <StatusWord tone={REQ[r.status].tone}>{REQ[r.status].label}</StatusWord>
                        <span className="text-sm text-faint">{r.required ? "Required" : "Nice to have"}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="border-t border-line px-5 py-3 text-sm text-bad sm:px-6">
          {error}
        </p>
      ) : null}
      <footer className="flex flex-wrap items-center gap-2 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6">
        <a
          href={job.applyUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 items-center gap-1.5 rounded-pill px-4 text-[15px] font-medium text-ink transition-colors duration-300 ease-out hover:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
        >
          View original posting
          <ArrowUpRight aria-hidden size={16} weight="light" className="text-icon" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        {/* Under the bar (T-017.1): browse only, no Pass or Prepare (INV-1). */}
        {actionable(match) ? (
          <>
            <Button variant="ghost" onClick={onPass} disabled={busy}>
              {pending === "pass" ? "Passing…" : "Not interested"}
            </Button>
            <Button type="button" onClick={onPrepare} disabled={busy} className="ml-auto max-sm:w-full">
              {pending === "prepare" ? "Preparing…" : "Prepare application"}
            </Button>
          </>
        ) : (
          <span className="ml-auto text-sm text-faint">Under your bar</span>
        )}
      </footer>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      {children}
    </section>
  );
}
