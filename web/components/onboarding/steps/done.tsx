"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, WarningCircle } from "@phosphor-icons/react";
import { Button, ButtonLink } from "@/components/shared/button";
import { useMatchActions, useMatches } from "@/hooks/use-matches";
import { useMe } from "@/hooks/use-me";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useFacts } from "@/hooks/use-profile";
import { doneState, pollMatches, shownMatches, type DoneState } from "@/lib/onboarding/finish";
import { queueRefusal } from "@/lib/queue-outcome";
import { useWizard } from "../wizard";
import { failureOf } from "./upload";

// Copy O7.*. "nocredits" has no string in copy.md yet; this one names no number and no spent credit (INV-5, INV-10).
const COPY: Record<DoneState, [string, string | null]> = {
  scoring: ["Checking recent jobs against your rules", "This takes a few minutes. You can leave this page. Matches will wait on the Matches page."],
  found: ["Your first matches", null],
  none: ["No match yet", "Nothing recent fits your rules yet. We keep checking new jobs."],
  unconfirmed: ["Matching starts once you confirm your facts", "Nothing is scored until you confirm at least one fact."],
  nocredits: ["Matching is paused", "Your plan has no applications left this cycle. Choose a plan to keep matching."],
};
const TODO = [
  ["Connect the browser extension", "Connect it once so it can fill applications you approved."],
  ["Set up reply forwarding", "Forward employer replies to your private address so they land in Replies."],
];

/**
 * O7 (spec 3): saves the step as done on open, then re-reads /matches on an interval up to a budget. Shows only scored
 * `new` matches; the primary action makes a draft in the queue and never approves (AC-O7-2).
 */
export function DoneStep() {
  const { back } = useWizard();
  const router = useRouter();
  const qc = useQueryClient();
  const { mutate, error } = useOnboarding().save;
  const sent = useRef(false); // Strict Mode runs the effect twice in development
  const me = useMe().data;
  const facts = useFacts().data;
  const matches = useMatches();
  const { queue } = useMatchActions();
  const [polling, setPolling] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    mutate({ step: "done" });
  }, [mutate]);

  const shown = shownMatches(matches.data ?? []);
  const state = doneState({
    confirmedAny: !!facts?.some((f) => f.confirmed),
    available: me?.credits.available ?? 0,
    found: shown.length,
    polling,
  });
  const scoring = state === "scoring";
  useEffect(() => {
    if (!scoring) return;
    return pollMatches(() => void qc.invalidateQueries({ queryKey: ["matches"] }), () => setPolling(false));
  }, [scoring, qc]);

  const [title, line] = COPY[state];
  const top = shown[0];

  return (
    <div className="ob-done">
      <h1 tabIndex={-1} className="ob-h1">
        {title}
      </h1>
      {line ? (
        <p className="ob-sub ob-done__line" role={scoring ? "status" : undefined}>
          {scoring ? <span aria-hidden className="ob-dot ob-dot--live" /> : null}
          {line}
        </p>
      ) : null}
      {error ? (
        <div className="ob-note">
          <p role="alert" className="ob-note__text">
            <WarningCircle size={18} aria-hidden />
            {failureOf(error, "Could not finish setup. Check your connection and try again.")}
          </p>
          <button type="button" className="ob-link" onClick={() => mutate({ step: "done" })}>
            Try again
          </button>
        </div>
      ) : null}

      {shown.length ? (
        <ul className="ob-matches" aria-label="Your first matches">
          {shown.map((m) => (
            <li key={m.id} className="ob-match">
              <div className="ob-match__head">
                <span className="ob-match__title">
                  {m.job.title}
                  <span className="ob-match__company">{m.company.name}</span>
                </span>
                <span className="ob-match__score">Fit {m.score}</span>
              </div>
              {m.reasons.length ? (
                <ul className="ob-match__reasons">
                  {m.reasons.slice(0, 3).map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="ob-done__go">
        {top ? (
          <div className="ob-done__primary">
            <Button
              // The label carries a job title: it wraps at 320px instead of running out of the card.
              className="ob-next h-auto min-h-12 max-w-full px-6 py-3 text-left text-base whitespace-normal"
              disabled={queue.isPending}
              onClick={() =>
                queue.mutate(top.id, {
                  onSuccess: (result) => {
                    const why = queueRefusal(result, top.company.name);
                    if (why) setRefusal(why);
                    else router.push("/queue");
                  },
                })
              }
            >
              {queue.isPending ? "Preparing…" : `Prepare an application for ${top.job.title}`}
              <ArrowRight size={18} aria-hidden className="ob-arrow" />
            </Button>
            <p className="ob-help">You review it before anything is sent.</p>
          </div>
        ) : state === "none" ? (
          <ButtonLink href="/preferences" className="ob-next h-12 px-6 text-base">
            Widen your rules
          </ButtonLink>
        ) : state === "unconfirmed" ? (
          <Button className="ob-next h-12 px-6 text-base" onClick={back}>
            Check your facts
          </Button>
        ) : state === "nocredits" ? (
          <ButtonLink href="/billing" className="ob-next h-12 px-6 text-base">
            See plans
          </ButtonLink>
        ) : (
          <ButtonLink href="/dashboard" className="ob-next h-12 px-6 text-base">
            Go to Overview
            <ArrowRight size={18} aria-hidden className="ob-arrow" />
          </ButtonLink>
        )}
        <Link href="/matches" className="ob-link">
          Go to matches
        </Link>
      </div>
      {queue.error || refusal ? (
        <p role="alert" className={`ob-note__text ob-done__refusal${refusal ? " ob-done__refusal--info" : ""}`}>
          <WarningCircle size={18} aria-hidden />
          {refusal ?? failureOf(queue.error, "Could not prepare a draft. Try again.")}
          {refusal ? (
            <Link href="/queue" className="ob-link">
              Open your review queue
            </Link>
          ) : null}
        </p>
      ) : null}

      <ul className="ob-todo" aria-label="Next steps">
        {TODO.map(([what, why]) => (
          <li key={what}>
            <Link href="/settings">
              <span className="ob-dot" aria-hidden />
              <span>
                <b>{what}</b> {why}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
