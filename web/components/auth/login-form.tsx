"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { Button } from "../shared/button";
import { Field, Input } from "../shared/field";
import { AuthHeading } from "./auth-heading";
import { COPY } from "./auth-messages";
import { EmailCodeForm, routeAfterSignIn } from "./email-code-form";
import { FormError, FormNotice, INPUT, PasswordInput, TermsNote, emailError, useFieldErrors } from "./fields";
import { SocialButtons } from "./social-buttons";

/** Code first (AC-L-1); the password form is for accounts made before T-009 (Q1). */
export function LoginForm() {
  const params = useSearchParams();
  // Same-site paths only, so ?next= cannot send someone to another site after signing in.
  const next = safeNext(params.get("next"));
  // A reset ends here with ?reset=1, and that person has a password.
  const [password, setPassword] = useState(Boolean(params.get("reset")));

  const intro = (
    <>
      {params.get("reset") ? <FormNotice>Password updated. Sign in with the new one.</FormNotice> : null}
      {/* R1 for Google: /onboarding keeps setup-not-done users and sends done ones on to ?next. */}
      <SocialButtons next={`/onboarding?next=${encodeURIComponent(next)}`} />
    </>
  );

  return (
    <div className="flex flex-col gap-5">
      {password ? (
        <>
          <AuthHeading title="Sign in" />
          {intro}
          <PasswordForm next={next} onUseCode={() => setPassword(false)} />
        </>
      ) : (
        <EmailCodeForm
          next={next}
          title="Sign in"
          intro={intro}
          footer={
            <button type="button" onClick={() => setPassword(true)} className="auth-link self-center text-sm">
              Use a password instead
            </button>
          }
        />
      )}
      <TermsNote />
      <p className="auth__switch">
        New here?{" "}
        <Link href="/sign-up" className="auth-link">
          Create an account
        </Link>
      </p>
    </div>
  );
}

function PasswordForm({ next, onUseCode }: { next: string; onUseCode: () => void }) {
  const router = useRouter();
  const { errors, check, clear } = useFieldErrors();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setError(null);
    const ok = check(e.currentTarget, { email: emailError(email), password: password ? undefined : "Enter your password." });
    if (!ok) return;
    setPending(true);
    const { error: err } = await authClient.signIn.email({ email, password }).catch(() => ({ error: { status: 0, code: undefined } }));
    if (!err) return router.push(await routeAfterSignIn(next));
    setPending(false);
    if (err.code === "EMAIL_NOT_VERIFIED") return router.push(`/verify-otp?email=${encodeURIComponent(email)}`);
    if (err.status === 429) return setError(COPY.verifyRate);
    if (!err.status || err.status >= 500) return setError(COPY.verifyFail);
    // Also the answer for an account with no password, so this never says which addresses have one.
    setError("Email or password is wrong.");
  }

  return (
    <form noValidate onSubmit={onSubmit} onInput={clear} className="flex flex-col gap-4">
      <Field label="Email" htmlFor="email" error={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={Boolean(errors.email) || undefined} className={INPUT} />
      </Field>
      {/* "Forgot password?" sits on the Password label's line, but after the field in the DOM, so Tab still goes
          password, then this link, then Sign in. */}
      <div className="relative">
        <Field label="Password" htmlFor="password" error={errors.password}>
          <PasswordInput id="password" name="password" autoComplete="current-password" required aria-invalid={Boolean(errors.password) || undefined} />
        </Field>
        <Link href="/forgot-password" className="auth-link absolute -top-0.5 right-0 text-sm">
          Forgot password?
        </Link>
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <button type="button" onClick={onUseCode} className="auth-link self-center text-sm">
        Use a code instead
      </button>
    </form>
  );
}
