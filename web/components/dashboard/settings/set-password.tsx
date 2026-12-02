"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useMe } from "@/hooks/use-me";
import { authClient } from "@/lib/auth-client";
import { CODE_ERRORS, PasswordInput } from "../../auth/fields";
import { Button } from "../../shared/button";
import { Input } from "../../shared/field";

/**
 * Add a password while signed in. Better Auth's email-code reset needs no session: it mails a code, then
 * emailOtp.resetPassword creates the credential account when there is none. The server revokes sessions on any password
 * reset, so the person signs in again afterwards; the form says so before they start.
 */
export function SetPassword() {
  const email = useMe().data?.user.email;
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "code">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!email) return;
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.emailOtp.sendVerificationOtp({ email, type: "forget-password" }).catch(() => ({ error: { status: 0 } }));
    setBusy(false);
    if (err) return setError("Could not send the email. Check your connection and try again.");
    setStep("code");
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email) return;
    const form = new FormData(e.currentTarget);
    const otp = String(form.get("otp")).trim();
    const password = String(form.get("password"));
    if (!/^\d{6}$/.test(otp)) return setError("Enter the 6-digit code.");
    if (password.length < 10) return setError("Use at least 10 characters.");
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.emailOtp.resetPassword({ email, otp, password }).catch(() => ({ error: { code: undefined as string | undefined, message: undefined as string | undefined } }));
    if (!err) return void router.replace("/login?reset=1");
    setBusy(false);
    setError((err.code && CODE_ERRORS[err.code]) || err.message || "Could not set the password. Try again.");
  }

  return (
    <div className="flex basis-full flex-col gap-3 pl-14">
      {step === "idle" ? (
        <>
          <p className="text-sm text-faint">We email a code. Enter it, then choose a password. Signing in by emailed code or Google needs no password, so add one only if you want it.</p>
          <Button size="sm" variant="secondary" className="self-start" disabled={busy || !email} onClick={send}>
            {busy ? "Sending…" : "Set a password"}
          </Button>
        </>
      ) : (
        <form onSubmit={save} className="flex max-w-sm flex-col gap-3">
          <p role="status" className="text-sm text-body">
            Check {email} for a code. After you save, you sign in once more with the new password.
          </p>
          <label className="flex flex-col gap-1 text-sm text-ink">
            Code
            <Input name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="h-11 text-base" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-ink">
            New password
            <PasswordInput name="password" autoComplete="new-password" />
          </label>
          <Button type="submit" size="sm" className="self-start" disabled={busy}>
            {busy ? "Saving…" : "Save password"}
          </Button>
        </form>
      )}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
