"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { Button } from "../shared/button";
import { Field, Input } from "../shared/field";
import { AuthHeading } from "./auth-heading";
import { afterSignInPath, sendCodeMessage, type AuthError } from "./auth-messages";
import { CodeStep } from "./code-step";
import { FormError, INPUT, emailError, useFieldErrors } from "./fields";

/**
 * One code request for every address, known or not (AC-S1-2): the API answers the same either way and so does this
 * form. Returns the message to show, or null when the code is on its way.
 */
export async function sendSignInCode(email: string) {
  const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" }).catch(() => ({ error: { status: 0 } }));
  return error ? sendCodeMessage(error) : null;
}

/** The code proves the address and signs in; a new address gets an account (name "" until onboarding asks). */
export async function verifySignInCode(email: string, otp: string): Promise<AuthError> {
  return (await authClient.signIn.emailOtp({ email, otp })).error;
}

/** R1 after any sign-in. /api/me failing is not a reason to strand someone on the code screen. */
export async function routeAfterSignIn(next: string, carry = "") {
  const step = await api<{ onboardingStep: string }>("/me")
    .then((me) => me.onboardingStep)
    .catch(() => null);
  return afterSignInPath(step, next, carry);
}

/**
 * Email, then the 6-digit code (S1 → S2), on /sign-up and /login. The address stays in state, so "Change email" goes
 * back with the field filled. `carry` reads the ?plan= query kept for onboarding, at sign-in time, so the form
 * itself needs no Suspense and prerenders. The page heading lives here because the code step has its own (S2.title), and
 * `intro` (plan note, Google) shows on the email step only, so the code step has one "Continue".
 */
export function EmailCodeForm({
  next,
  carry,
  title,
  lead,
  intro,
  footer,
}: {
  next: string;
  carry?: () => string;
  title: string;
  lead?: string;
  intro?: ReactNode;
  footer?: ReactNode;
}) {
  const router = useRouter();
  const { errors, check, clear } = useFieldErrors();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = email.trim();
    setError(null);
    if (!check(e.currentTarget, { email: emailError(value) })) return;
    setPending(true);
    const message = await sendSignInCode(value);
    setPending(false);
    if (message) return setError(message);
    setSentTo(value);
  }

  if (sentTo)
    return (
      <>
        <AuthHeading title="Check your email" />
        <CodeStep
          email={sentTo}
          purpose="sign-in"
          submitLabel="Continue"
          onChange={() => setSentTo(null)}
          verify={(otp) => verifySignInCode(sentTo, otp)}
          onVerified={async () => router.push(await routeAfterSignIn(next, carry?.()))}
        />
      </>
    );

  return (
    <>
      <AuthHeading title={title} body={lead} />
      {intro}
      <form noValidate onSubmit={onSubmit} onInput={clear} className="flex flex-col gap-4">
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            // Back from "Change email" the address is already filled; focus returns to it.
            autoFocus={email !== ""}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(errors.email) || undefined}
            className={INPUT}
          />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Sending…" : "Send code"}
        </Button>
        {footer}
      </form>
    </>
  );
}
