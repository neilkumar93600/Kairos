"use client";

import type { ApplicationFit } from "@auto-career/shared";
import { useApplications } from "@/hooks/use-applications";
import type { Fact } from "@/hooks/use-profile";
import { cn } from "@/lib/utils";
import { Button } from "../../shared/button";
import { FitRing } from "../matches/match-card";
import { FactChip } from "./application-editor";

/** Fit reasons as the match card draws them: a short rule, then the sentence. */
export function FitReasons({ reasons, className }: { reasons: string[]; className?: string }) {
  return (
    <ul className={cn("flex flex-col gap-1", className)}>
      {reasons.map((r, i) => (
        // Index key: two reasons can read the same and the list never reorders.
        <li key={i} className="flex gap-2 text-sm leading-5 text-body">
          <span aria-hidden className="mt-2 h-px w-2.5 shrink-0 bg-rule" />
          {r}
        </li>
      ))}
    </ul>
  );
}

/** Why the job fits, above the draft: the ring and every reason. Nothing when the job has no score (INV-1: never padded). */
export function FitHeader({ fit }: { fit: ApplicationFit }) {
  if (!fit) return null;
  return (
    <section aria-label="Why it fits" className="flex items-start gap-4">
      <FitRing score={fit.score} />
      {fit.reasons.length ? (
        <div className="flex min-w-0 flex-col gap-1.5 pt-0.5">
          <p className="text-xs font-medium text-faint">Why it fits</p>
          <FitReasons reasons={fit.reasons} />
        </div>
      ) : null}
    </section>
  );
}

/**
 * FitHeader for one draft. The fit comes on the draft list rows (GET /applications), not on the detail, so this reads
 * the queue's own cached list: free on the queue's right pane, one list request on a cold full page.
 */
export function DraftFit({ id }: { id: string }) {
  const { data } = useApplications("draft");
  return <FitHeader fit={data?.find((a) => a.id === id)?.fit ?? null} />;
}

// Sample content (T-016.4 QS-01..QS-13): visibly fake, no real employer, no numbers that read as results.
const SAMPLE_FIT: ApplicationFit = {
  score: 86,
  reasons: ["Your resume shows the main tools this role asks for.", "The location and level match your preferences."],
};
const sampleFact = (id: string, kind: Fact["kind"], text: string): Fact => ({ id, kind, text, sourceSpan: null, confirmed: true });
const SAMPLE_LINES: { text: string; fact: Fact }[] = [
  { text: "Built and ran a service that handled a steady stream of requests.", fact: sampleFact("sample-1", "role", "Example job, Example Co") },
  { text: "Worked with another team to ship a feature on schedule.", fact: sampleFact("sample-2", "project", "Example project") },
  { text: "Wrote tests and fixed bugs before each release.", fact: sampleFact("sample-3", "role", "Example job, Example Co") },
];
export const SAMPLE_APPROVE_HINT = "This is a sample. Real drafts can be approved.";

/**
 * The queue's empty-state preview (docs/DESIGN.md D16 Preview): a draft as the queue shows it, from the real parts (fit
 * ring and reasons, cited-fact chips, the Approve button) fed sample data. EmptyState renders it inert; Approve is also
 * aria-disabled, so no path here approves anything (INV-3).
 */
export function SampleDraft() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-0.5">
        <p className="text-lg leading-tight font-medium tracking-[-0.01em] text-ink">Sample role</p>
        <p className="text-sm text-body">Example Co · Remote</p>
      </div>
      <FitHeader fit={SAMPLE_FIT} />
      <section aria-label="Resume lines" className="flex flex-col gap-4 border-t border-line pt-4">
        <p className="text-sm font-medium text-ink">Resume lines</p>
        {SAMPLE_LINES.map(({ text, fact }) => (
          <div key={fact.id + text} className="flex flex-col gap-2">
            <p className="text-[15px] leading-relaxed text-ink">{text}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-faint">Cites</span>
              <FactChip id={fact.id} fact={fact} />
            </div>
          </div>
        ))}
      </section>
      {/* ponytail: the SAMPLE chip and the caption already say it is a sample; the hint stays as the tooltip only (unslop: say it once). */}
      <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-faint">Sample data. Your drafts use your own facts.</p>
        <Button type="button" aria-disabled="true" title={SAMPLE_APPROVE_HINT} className="self-start opacity-50 sm:self-auto">
          Approve
        </Button>
      </div>
    </div>
  );
}
