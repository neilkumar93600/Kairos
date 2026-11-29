"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "../shared/button";
import { CODE_ERRORS, codeMessage, sendCodeMessage, type AuthError } from "./auth-messages";
import { CodeInput, FormError } from "./fields";

/** Seconds before another code can be asked for. The API also caps code emails per address and per hour. */
const RESEND_AFTER = 30;

type Purpose = "sign-in" | "email-verification" | "forget-password";

/**
 * The email-code step, shared by code sign-in, legacy email verification and forgot password. It names the address the
 * code went to, centres the six boxes in two groups of three, and offers a new code after 30 seconds. `verify` returns
 * the API's error, or null when the code is right. "Change email" is a link (`changeHref`) or, inside a form that keeps
 * the address in state, a button (`onChange`).
 */
export function CodeStep({
  email,
  purpose,
  verify,
  onVerified,
  submitLabel,
  changeHref,
  onChange,
}: {
  email: string;
  purpose: Purpose;
  verify: (otp: string) => Promise<AuthError>;
  onVerified: (otp: string) => void;
  submitLabel: string;
  changeHref?: string;
  onChange?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // A wrong or spent code is cleared by remounting the boxes. They take focus on arrival and after each clear.
  const [attempt, setAttempt] = useState(0);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const otp = String(new FormData(e.currentTarget).get("otp")).trim();
    if (otp.length !== 6) return setError("Enter the 6-digit code from the email.");
    setError(null);
    setPending(true);
    const err = await verify(otp).catch((): AuthError => ({ status: 0 }));
    setPending(false);
    if (!err) return onVerified(otp);
    setError(codeMessage(err));
    if (err.code === "USER_NOT_FOUND" || (err.code && CODE_ERRORS[err.code])) setAttempt((n) => n + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <p id="otp-sent" className="text-body">
        We sent a 6-digit code to <span className="font-medium text-ink wrap-anywhere">{email}</span>. It expires in 10 minutes.{" "}
        {onChange ? (
          <button type="button" onClick={onChange} className="auth-link">
            Change email
          </button>
        ) : (
          <Link href={changeHref ?? "/login"} className="auth-link">
            Change email
          </Link>
        )}
      </p>
      <form noValidate onSubmit={onSubmit} onInput={() => setError(null)} className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-3">
          <label htmlFor="otp" className="sr-only">
            6-digit code
          </label>
          {/* No auto-submit: the code is checked only when the button (or Enter) is pressed. */}
          <CodeInput key={attempt} autoFocus invalid={Boolean(error)} aria-describedby={error ? "otp-error otp-sent" : "otp-sent"} />
          {error ? (
            <p id="otp-error" role="alert" className="text-center text-sm text-bad">
              {error}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Checking…" : submitLabel}
        </Button>
      </form>
      <Resend email={email} purpose={purpose} />
    </div>
  );
}

/** "Resend in 30 s" counting down, then a real button; sending a code starts the count again. */
function Resend({ email, purpose }: { email: string; purpose: Purpose }) {
  const [left, setLeft] = useState(RESEND_AFTER);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  async function resend() {
    setError(null);
    setSending(true);
    const { error: err } = await authClient.emailOtp.sendVerificationOtp({ email, type: purpose }).catch(() => ({ error: { status: 0 } }));
    setSending(false);
    if (err) return setError(sendCodeMessage(err));
    setSent((n) => n + 1);
    setLeft(RESEND_AFTER);
  }

  return (
    <div className="flex flex-col gap-1">
      <p className="auth__switch">
        Did not get it?{" "}
        {left > 0 ? (
          // The count is shown, not announced each second; the button that replaces it is reachable by Tab.
          <span className="text-faint tabular-nums">Resend in {left} s</span>
        ) : (
          <button type="button" onClick={resend} disabled={sending} className="auth-link">
            {sending ? "Sending…" : "Resend code"}
          </button>
        )}
      </p>
      <p role="status" className="text-sm text-ink">
        {sent > 0 ? "A new code is on its way. Nothing yet? Look in spam or promotions." : null}
      </p>
      <FormError>{error}</FormError>
    </div>
  );
}
