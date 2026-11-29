import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  search: new URLSearchParams(),
  push: vi.fn(),
  send: vi.fn(),
  signInOtp: vi.fn(),
  api: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }), useSearchParams: () => m.search }));
vi.mock("@/hooks/use-auth-providers", () => ({ useAuthProviders: () => ({ social: ["google"], isLoading: false }) }));
vi.mock("@/lib/api", () => ({ api: m.api }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    emailOtp: { sendVerificationOtp: m.send, verifyEmail: vi.fn() },
    signIn: { emailOtp: m.signInOtp, social: vi.fn(), email: vi.fn() },
    signUp: { email: vi.fn() },
  },
}));

const { COPY, CODE_ERRORS, FREE_CREDITS, afterSignInPath, codeMessage, credentialSignUp, oauthErrorMessage, sendCodeMessage } = await import(
  "@/components/auth/auth-messages"
);
const { routeAfterSignIn, sendSignInCode, verifySignInCode } = await import("@/components/auth/email-code-form");
const { errorReturn } = await import("@/components/auth/social-buttons");
const { planCarry } = await import("@/components/auth/sign-up-form");
const { CodeStep } = await import("@/components/auth/code-step");
const SignUpPage = (await import("@/app/(auth)/sign-up/page")).default;
const LoginPage = (await import("@/app/(auth)/login/page")).default;

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;
const TERMS = /By continuing, you agree to the <a [^>]*href="\/terms"[^>]*>Terms of Service<\/a> and have read the <a [^>]*href="\/privacy"[^>]*>Privacy Policy<\/a>\./;

beforeEach(() => {
  m.search = new URLSearchParams();
  vi.clearAllMocks();
});
afterEach(() => {
  delete process.env.NEXT_PUBLIC_AUTH_CREDENTIAL_SIGNUP;
});

describe("send code errors (S1)", () => {
  it("429 with signup_cap_reached has its own line, offering Google", () => {
    expect(sendCodeMessage({ status: 429, code: "signup_cap_reached" })).toBe(COPY.cap);
    expect(COPY.cap).toMatch(/continue with Google/);
  });
  it("429 without a code is the send limit, never the cap", () => {
    expect(sendCodeMessage({ status: 429, message: "Too many attempts for this email. Try again later." })).toBe(COPY.rate);
    expect(COPY.rate).not.toBe(COPY.cap);
  });
  it("422 email_undeliverable", () => {
    expect(sendCodeMessage({ status: 422, code: "email_undeliverable" })).toBe(COPY.undeliverable);
  });
  it("network and 5xx: retry line, no code or stack", () => {
    expect(sendCodeMessage({ status: 0 })).toBe(COPY.sendFail);
    expect(sendCodeMessage({ status: 500, message: "TypeError: boom" })).toBe(COPY.sendFail);
  });
});

describe("code check errors (S2)", () => {
  it("wrong, unknown-user, expired and spent codes", () => {
    expect(codeMessage({ status: 400, code: "INVALID_OTP" })).toBe(CODE_ERRORS.INVALID_OTP);
    expect(codeMessage({ status: 400, code: "USER_NOT_FOUND" })).toBe(CODE_ERRORS.INVALID_OTP);
    expect(codeMessage({ status: 400, code: "OTP_EXPIRED" })).toBe(CODE_ERRORS.OTP_EXPIRED);
    expect(codeMessage({ status: 400, code: "TOO_MANY_ATTEMPTS" })).toMatch(/Send a new one/);
  });
  it("sign-up cap at account creation vs a plain verify limit", () => {
    expect(codeMessage({ status: 429, code: "signup_cap_reached" })).toBe(COPY.cap);
    expect(codeMessage({ status: 429 })).toBe(COPY.verifyRate);
  });
  it("anything else is said as a failure to check, not a wrong code", () => {
    expect(codeMessage({ status: 503 })).toBe(COPY.verifyFail);
  });
});

describe("Google ?error= on return", () => {
  it("signup_cap_reached drops the Google suggestion", () => {
    expect(oauthErrorMessage("signup_cap_reached")).toBe(COPY.capGoogle);
    expect(COPY.capGoogle).not.toMatch(/Google/);
  });
  it("account_not_linked keeps its own line; others are a generic failure; none is nothing", () => {
    expect(oauthErrorMessage("account_not_linked")).toBe(COPY.notLinked);
    expect(oauthErrorMessage("invalid_code")).toBe(COPY.googleFail);
    expect(oauthErrorMessage(null)).toBeNull();
  });
  it("comes back to the same page and query, minus an older error", () => {
    expect(errorReturn({ pathname: "/sign-up", search: "?plan=pro&interval=month&error=x&error_description=y" })).toBe("/sign-up?plan=pro&interval=month");
    expect(errorReturn({ pathname: "/login", search: "" })).toBe("/login");
  });
});

describe("email code requests", () => {
  it("sends the same sign-in request for any address and moves on when the API says ok", async () => {
    m.send.mockResolvedValue({ data: { success: true }, error: null });
    expect(await sendSignInCode("known@test.local")).toBeNull();
    expect(await sendSignInCode("unknown@test.local")).toBeNull();
    expect(m.send.mock.calls).toEqual([[{ email: "known@test.local", type: "sign-in" }], [{ email: "unknown@test.local", type: "sign-in" }]]);
  });
  it("turns API errors and a dropped request into the S1 lines", async () => {
    m.send.mockResolvedValueOnce({ error: { status: 422, code: "email_undeliverable" } });
    expect(await sendSignInCode("a@test.local")).toBe(COPY.undeliverable);
    m.send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await sendSignInCode("a@test.local")).toBe(COPY.sendFail);
  });
  it("checks the code with signIn.emailOtp", async () => {
    m.signInOtp.mockResolvedValue({ error: { status: 400, code: "INVALID_OTP" } });
    expect(await verifySignInCode("a@test.local", "123456")).toEqual({ status: 400, code: "INVALID_OTP" });
    expect(m.signInOtp).toHaveBeenCalledWith({ email: "a@test.local", otp: "123456" });
  });
});

describe("where a signed-in user goes (R1)", () => {
  it("setup not done: onboarding, with the chosen plan carried", async () => {
    m.api.mockResolvedValue({ onboardingStep: "goals" });
    expect(await routeAfterSignIn("/dashboard", "?plan=pro&interval=month")).toBe("/onboarding?plan=pro&interval=month");
  });
  it("done: ?next or the dashboard, same-site only", async () => {
    m.api.mockResolvedValue({ onboardingStep: "done" });
    expect(await routeAfterSignIn("/queue")).toBe("/queue");
    expect(afterSignInPath("done", "//evil.test")).toBe("/dashboard");
  });
  it("/api/me failing still leaves the code screen", async () => {
    m.api.mockRejectedValue(new Error("down"));
    expect(await routeAfterSignIn("/dashboard")).toBe("/dashboard");
  });
  it("carries only a paid plan sold at that interval", () => {
    expect(planCarry(new URLSearchParams("plan=pro&interval=month"))).toBe("?plan=pro&interval=month");
    expect(planCarry(new URLSearchParams("plan=free&interval=month"))).toBe("");
  });
});

describe("/sign-up", () => {
  it("one email field, no password, no name; Google and the terms line", () => {
    const page = html(createElement(SignUpPage));
    expect(count(page, /<input/g)).toBe(1);
    expect(page).toMatch(/type="email"/);
    expect(page).not.toMatch(/type="password"|Full name/);
    expect(page).toMatch(/Send code/);
    expect(page).toMatch(/Continue with Google/);
    expect(page).toMatch(TERMS);
    expect(page).toContain(`Free to start. ${FREE_CREDITS} applications to try, no card.`);
    expect(count(page, /<h1/g)).toBe(1);
    expect(page).toMatch(/<h1 class="auth__h1">Create your account<\/h1>/);
  });
  it("shows the picked plan without a price", () => {
    m.search = new URLSearchParams("plan=pro&interval=month");
    expect(html(createElement(SignUpPage))).toMatch(/You picked Pro\. Choose it after setup\./);
  });
  it("rollback flag on brings back the password form; off or unset keeps the code form", () => {
    expect(credentialSignUp(undefined)).toBe(false);
    expect(credentialSignUp("0")).toBe(false);
    process.env.NEXT_PUBLIC_AUTH_CREDENTIAL_SIGNUP = "1";
    const page = html(createElement(SignUpPage));
    expect(page).toMatch(/type="password"/);
    expect(page).toMatch(/Full name/);
    expect(page).toMatch(TERMS);
    expect(page).toMatch(/<h1 class="auth__h1">Create your account<\/h1>/);
  });
});

describe("/login", () => {
  it("code first: email only, a password link, the terms line", () => {
    const page = html(createElement(LoginPage));
    expect(page).not.toMatch(/type="password"/);
    expect(page).toMatch(/Send code/);
    expect(page).toMatch(/Use a password instead/);
    expect(page).toMatch(/Continue with Google/);
    expect(page).toMatch(TERMS);
    expect(page).toMatch(/New here\?/);
    expect(count(page, /<h1/g)).toBe(1);
    expect(page).toMatch(/<h1 class="auth__h1">Sign in<\/h1>/);
  });
  it("after a password reset the password form is open, with Forgot password", () => {
    m.search = new URLSearchParams("reset=1");
    const page = html(createElement(LoginPage));
    expect(page).toMatch(/type="password"/);
    expect(page).toMatch(/Forgot password\?/);
    expect(page).toMatch(/Use a code instead/);
    expect(page).toMatch(/Password updated/);
  });
  it("Google's ?error=signup_cap_reached shows under the button", () => {
    m.search = new URLSearchParams("error=signup_cap_reached");
    expect(html(createElement(LoginPage))).toContain(COPY.capGoogle);
  });
});

describe("code step", () => {
  it("names the address and offers Change email as a button when the form keeps the address", () => {
    const step = html(
      createElement(CodeStep, { email: "a@test.local", purpose: "sign-in", submitLabel: "Continue", onChange: () => {}, verify: async () => null, onVerified: () => {} }),
    );
    expect(step).toMatch(/We sent a 6-digit code to <span[^>]*>a@test\.local<\/span>/);
    expect(step).toMatch(/<button type="button" class="auth-link">Change email<\/button>/);
    expect(step).toMatch(/Resend in 30 s/);
  });
});

describe("Google from /login lands on /onboarding (R1)", () => {
  it("a done user goes on to a same-site ?next, anything else to the dashboard", async () => {
    const { doneTarget } = await import("@/components/onboarding/wizard");
    expect(doneTarget("?next=%2Fmatches")).toBe("/matches");
    expect(doneTarget("?next=https%3A%2F%2Fevil.test")).toBe("/dashboard");
    expect(doneTarget("?next=%2F%2Fevil.test")).toBe("/dashboard");
    expect(doneTarget("")).toBe("/dashboard");
    // Back to the wizard itself would replace the page with itself and leave its skeleton up.
    expect(doneTarget("?next=%2Fonboarding")).toBe("/dashboard");
    expect(doneTarget("?next=%2Fonboarding%3Fplan%3Dpro")).toBe("/dashboard");
    // Dot segments that resolve to "//host" (appsec R1), via the safeNext hotfix merged below.
    expect(doneTarget("?next=%2F.%2F%2Fevil.com")).toBe("/dashboard");
  });
});
