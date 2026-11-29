import { PLANS } from "@auto-career/shared";
import { safeNext } from "@/lib/safe-next";

/** Better Auth client error: `code` from the API body, `status` from the response (0 when the request never landed). */
export type AuthError = { code?: string; message?: string; status?: number } | null;

/** Strings by ID from docs/superpowers/specs/2026-11-29-signup-onboarding-v2/copy.md. */
export const COPY = {
  rate: "Too many codes for now. Wait a few minutes, then try again.",
  cap: "Too many accounts were made from this network today. Try again tomorrow, or continue with Google.",
  capGoogle: "Too many accounts were made from this network today. Try again tomorrow.",
  undeliverable: "We cannot deliver email to this address. Check it, or use another.",
  sendFail: "Could not send the code. Check your connection and try again.",
  googleFail: "Could not sign in with Google. Try again or use your email.",
  // Not in copy.md (ux-writer to confirm): Google met an unverified password account for the same address.
  notLinked: "This email already has an account that is not verified yet. Sign in with an email code, then try Google again.",
  verifyRate: "Too many tries for now. Wait a minute, then try again.",
  verifyFail: "Could not check the code right now. Try again in a moment.",
} as const;

/** Better Auth's email-code errors in plain words (copy.md S2.wrong, S2.expired, S2.tries). */
export const CODE_ERRORS: Record<string, string> = {
  INVALID_OTP: "That code did not work. Check it or send a new one.",
  OTP_EXPIRED: "That code has expired. Send a new one.",
  TOO_MANY_ATTEMPTS: "Too many tries with this code. Send a new one.",
};

const CAP = "signup_cap_reached";

/** Send code (S1) and Resend (S2). The sign-up cap carries a code; every other 429 is the send limit. */
export function sendCodeMessage(err: NonNullable<AuthError>) {
  if (err.code === CAP) return COPY.cap;
  if (err.status === 429) return COPY.rate;
  if (err.code === "email_undeliverable") return COPY.undeliverable;
  return COPY.sendFail;
}

/**
 * Checking a code. USER_NOT_FOUND reads as a wrong code, so this step never says whether an account exists. Anything
 * the API did not say about the code itself (down, 500, limits) is said as what it is.
 */
export function codeMessage(err: NonNullable<AuthError>) {
  if (err.code === CAP) return COPY.cap;
  if (err.code === "USER_NOT_FOUND") return CODE_ERRORS.INVALID_OTP!;
  if (err.code && CODE_ERRORS[err.code]) return CODE_ERRORS[err.code]!;
  if (err.status === 429) return COPY.verifyRate;
  return COPY.verifyFail;
}

/** `?error=` on the page Google sent the visitor back to (errorCallbackURL). */
export function oauthErrorMessage(error: string | null) {
  if (!error) return null;
  if (error === CAP) return COPY.capGoogle;
  if (error === "account_not_linked") return COPY.notLinked;
  return COPY.googleFail;
}

/** R1 (spec section 4): setup not done goes to onboarding, carrying ?plan; done goes to ?next or the dashboard. */
export function afterSignInPath(onboardingStep: string | null, next: string, carry = "") {
  if (onboardingStep !== null && onboardingStep !== "done") return `/onboarding${carry}`;
  return safeNext(next);
}

/** S1.sub: the Free allowance read from plans.ts (INV-10). */
export const FREE_CREDITS = PLANS.find((p) => p.id === "free")!.applicationsPerCycle;

/**
 * Rollback (spec section 9, server AUTH_CREDENTIAL_SIGNUP): "1" brings back the password sign-up form. Next inlines
 * NEXT_PUBLIC_* at build, so flipping it needs a redeploy, not a code change.
 */
export function credentialSignUp(flag = process.env.NEXT_PUBLIC_AUTH_CREDENTIAL_SIGNUP) {
  return flag === "1";
}
