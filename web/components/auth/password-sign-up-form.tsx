"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "../shared/button";
import { Field, Input } from "../shared/field";
import { FormError, INPUT, PasswordInput, TermsNote, emailError, useFieldErrors } from "./fields";
import { PlanNote, planCarry } from "./sign-up-form";
import { SocialButtons } from "./social-buttons";

/**
 * Rollback only (spec section 9): the pre-T-009 password sign-up, shown while NEXT_PUBLIC_AUTH_CREDENTIAL_SIGNUP=1 and the
 * server has AUTH_CREDENTIAL_SIGNUP=1. Kept one release, then deleted.
 */
export function PasswordSignUpForm() {
  const router = useRouter();
  const { errors, check, clear } = useFieldErrors();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name"));
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setError(null);
    const ok = check(e.currentTarget, {
      name: name.trim() ? undefined : "Enter your full name.",
      email: emailError(email),
      password: password.length < 10 ? "Use at least 10 characters for your password." : undefined,
    });
    if (!ok) return;
    setPending(true);
    const { error: err } = await authClient.signUp.email({ name, email, password });
    setPending(false);
    // Fixed strings only, like the other forms: the server's message is never shown (appsec R1).
    if (err) return setError(err.status === 429 ? "Too many tries. Wait a few minutes, then try again." : "Could not create the account. Check your details and try again.");
    // Read here rather than with the hook, so only the note waits on Suspense and the form itself prerenders.
    const carry = planCarry(new URLSearchParams(window.location.search)).replace("?", "&");
    router.push(`/verify-otp?email=${encodeURIComponent(email)}${carry}`);
  }

  return (
    <div className="flex flex-col gap-5">
      <Suspense>
        <PlanNote />
      </Suspense>
      <SocialButtons next="/onboarding" />
      <form noValidate onSubmit={onSubmit} onInput={clear} className="flex flex-col gap-4">
        <Field label="Full name" htmlFor="name" hint="As it should appear on applications." error={errors.name}>
          <Input id="name" name="name" autoComplete="name" required aria-invalid={Boolean(errors.name) || undefined} className={INPUT} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={Boolean(errors.email) || undefined} className={INPUT} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 10 characters." error={errors.password}>
          <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={10} aria-invalid={Boolean(errors.password) || undefined} />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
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
