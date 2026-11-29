"use client";

import { BILLING_INTERVALS, PLANS } from "@auto-career/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { FREE_CREDITS } from "./auth-messages";
import { EmailCodeForm } from "./email-code-form";
import { TermsNote } from "./fields";
import { SocialButtons } from "./social-buttons";

/** S1.title and S1.sub; the rollback form uses them too. */
export const SIGN_UP_TITLE = "Create your account";
export const SIGN_UP_LEAD = `Free to start. ${FREE_CREDITS} applications to try, no card.`;

/**
 * ?plan=&interval= from /pricing (docs/03-app-flow.md), kept only when it names a paid plan sold at that interval.
 * Free and anything unknown return null.
 */
export function chosenPlan(params: { get(name: string): string | null }) {
  const plan = PLANS.find((p) => p.id === params.get("plan"));
  const interval = BILLING_INTERVALS.find((i) => i === params.get("interval"));
  return plan && interval && plan.priceUsd[interval] ? { plan, interval } : null;
}

/** The query that carries the chosen plan on to onboarding, or "". */
export function planCarry(params: { get(name: string): string | null }) {
  const chosen = chosenPlan(params);
  return chosen ? `?plan=${chosen.plan.id}&interval=${chosen.interval}` : "";
}

/** Every new account starts on Free (PRD AC 1); paid plans are bought later from /billing (copy.md S1.plan). */
export function PlanNote() {
  const chosen = chosenPlan(useSearchParams());
  if (!chosen) return null;
  return <p className="text-sm font-medium text-ink">You picked {chosen.plan.name}. Choose it after setup.</p>;
}

/** S1: Google, or an email and a code. No name, no password (spec S1). */
export function SignUpForm() {
  return (
    <div className="flex flex-col gap-5">
      <EmailCodeForm
        next="/dashboard"
        carry={() => planCarry(new URLSearchParams(window.location.search))}
        title={SIGN_UP_TITLE}
        lead={SIGN_UP_LEAD}
        intro={
          <>
            <Suspense>
              <PlanNote />
            </Suspense>
            <SocialButtons next={() => `/onboarding${planCarry(new URLSearchParams(window.location.search))}`} />
          </>
        }
      />
      <TermsNote />
      <p className="auth__switch">
        Already have an account?{" "}
        <Link href="/login" className="auth-link">
          Sign in
        </Link>
      </p>
    </div>
  );
}
