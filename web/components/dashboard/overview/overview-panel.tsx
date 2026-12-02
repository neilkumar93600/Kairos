"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "@phosphor-icons/react";
import { useApplications } from "@/hooks/use-applications";
import { useMatches } from "@/hooks/use-matches";
import { useMe } from "@/hooks/use-me";
import { useFacts, useProfile } from "@/hooks/use-profile";
import { formatDate } from "@/lib/utils";
import { Button } from "../../shared/button";
import { ErrorNote } from "../../shared/error-note";
import { DataRow, Panel } from "../../shared/panel";
import { Skeleton } from "../../shared/skeleton";
import { useLatestImport } from "../../shared/resume-upload";
import { AppRail } from "../rail/app-rail";
import { InterviewCard } from "./interview-card";
import { resumeItem } from "./resume-step";
import { SearchStatus } from "./search-status";
import { SetupChecklist } from "./setup-checklist";
import { SubmittedChart } from "./submitted-chart";

/** One column. From xl the right rail is the dashboard layout's, shared by every page (T-014); below xl it stacks here. */
const GRID = "min-w-0";

/**
 * One big figure, one link (Synthex layer): a small Deep Ash label over a large light numeral. `undefined` is still
 * loading (a skeleton of the same height, so the grid never shifts); `null` means its query failed.
 */
function Figure({ label, value, href }: { label: string; value: number | null | undefined; href: string }) {
  return (
    <Link
      href={href}
      className="group flex min-h-32 flex-col justify-between gap-6 rounded-input p-5 transition-colors duration-300 ease-out hover:bg-sunk/70 active:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink lg:min-h-36 lg:p-6"
    >
      <span className="flex items-start justify-between gap-2 text-sm text-faint">
        {label}
        <ArrowUpRight aria-hidden size={16} weight="light" className="mt-0.5 shrink-0 text-icon transition-colors duration-300 ease-out group-hover:text-ink" />
      </span>
      {value === undefined ? (
        <Skeleton className="h-11 w-16 lg:h-13" />
      ) : value === null ? (
        <span className="text-sm text-body">Could not load</span>
      ) : (
        <span className="text-[44px] leading-none font-light tracking-[-0.02em] text-ink tabular-nums lg:text-[52px] xl:text-[56px]">{value.toLocaleString("en-US")}</span>
      )}
    </Link>
  );
}

function Retry({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <ErrorNote error={error} />
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** Where the search stands today. */
export function OverviewPanel() {
  const me = useMe();
  const facts = useFacts();
  const profile = useProfile();
  const matches = useMatches();
  const drafts = useApplications("draft");
  const submitted = useApplications("submitted");
  const latest = useLatestImport();
  const router = useRouter();
  // R1 (onboarding v2 spec 4): setup not done goes to the wizard, also when sign-in could not read /api/me and fell back here.
  const unfinished = !!me.data && me.data.onboardingStep !== "done";
  useEffect(() => {
    if (unfinished) router.replace("/onboarding");
  }, [unfinished, router]);

  if (me.error) return <Retry error={me.error} onRetry={() => me.refetch()} />;
  // Only `me` holds the page: it carries the credits figure and the onboarding redirect, and a user on the way to the
  // wizard should not see the overview flash first. Every other section renders as its own query lands (T-016.6).
  if (!me.data || unfinished)
    return (
      <div className={GRID} aria-busy="true" aria-label="Loading">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-74 w-full rounded-card lg:h-42" />
          <Skeleton className="h-96 w-full rounded-card" />
          <Skeleton className="h-56 w-full rounded-card" />
        </div>
      </div>
    );

  const newMatches = matches.error ? null : matches.data?.filter((m) => m.status === "new").length;
  const draftCount = drafts.error ? null : drafts.data?.length;
  const recent = [...(submitted.data ?? [])].sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? "")).slice(0, 5);

  // The next step lives in GreetingHeader, beside the page title.
  return (
    <div className={GRID}>
      <div className="flex min-w-0 flex-col gap-6">
        {/* The checklist alone waits for facts, rules and the latest import, in a skeleton of its own, so it never
            flashes "Add your resume" before the import says it is reading. If facts or rules failed, done is unknown:
            leave it out rather than nag about finished steps. */}
        {facts.isPending || profile.isPending || latest.pending ? (
          <div data-loading="setup">
            {/* About the two-item checklist's height, so most accounts see no jump when it lands. */}
            <Skeleton className="h-67 w-full rounded-card" />
          </div>
        ) : facts.data && profile.data ? (
          <SetupChecklist
            me={me.data}
            resume={resumeItem({ facts: facts.data, parse: latest.parse, failure: latest.failure, setupDone: me.data.onboardingStep === "done" })}
            hasRules={profile.data.preferences != null}
          />
        ) : null}
        <InterviewCard me={me.data} />

        <div className="glass-panel grid grid-cols-2 gap-1 rounded-card p-3 lg:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
          <Figure label="Credits available" value={me.data.credits.available} href="/billing" />
          <Figure label="New matches" value={newMatches} href="/matches" />
          <Figure label="Drafts waiting" value={draftCount} href="/queue" />
          <Figure label="Submitted" value={submitted.error ? null : submitted.data?.length} href="/applications" />
        </div>

        {submitted.error ? (
          <Panel title="Submitted per day" description="The last 14 days.">
            <Retry error={submitted.error} onRetry={() => submitted.refetch()} />
          </Panel>
        ) : !submitted.data ? (
          <Skeleton className="h-96 w-full rounded-card" />
        ) : submitted.data.length === 0 ? (
          // No history yet: what Kairos is doing replaces an empty chart and an empty activity list.
          <SearchStatus prefs={profile.data?.preferences} newMatches={newMatches} />
        ) : (
          <>
            <SubmittedChart submittedAt={submitted.data.map((a) => a.submittedAt)} />
            <Panel title="Recent activity" flush>
              {recent.map((a) => (
                <DataRow key={a.id} className="justify-between">
                  <Link
                    href={`/applications/${a.id}`}
                    className="min-w-0 flex-1 truncate text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
                  >
                    {a.job.title}, <span className="text-body">{a.company.name}</span>
                  </Link>
                  {a.submittedAt ? <span className="text-sm text-body tabular-nums">{formatDate(a.submittedAt)}</span> : null}
                </DataRow>
              ))}
            </Panel>
          </>
        )}

        {/* Below xl the layout's rail column is hidden; its content stacks under the column here instead (T-016.6). */}
        <AppRail className="md:grid md:grid-cols-2 md:items-start xl:hidden" />
      </div>
    </div>
  );
}
