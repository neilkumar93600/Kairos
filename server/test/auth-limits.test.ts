import { beforeEach, describe, expect, it, vi } from "vitest";

// hit() is the shared Postgres counter; here it is an in-memory stand-in, so the per-email rules run without a database.
const counts = new Map<string, number>();
vi.mock("../src/middleware/rate-limit", async (original) => ({
  ...(await original<object>()),
  hit: vi.fn(async (key: string) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { count: counts.get(key)!, resetAt: new Date(Date.now() + 60_000) };
  }),
}));

const { auth, limitByEmail, limitSignUp } = await import("../src/lib/auth");

beforeEach(() => counts.clear());

describe("Better Auth rate-limit options", () => {
  it("keys on the resolved client IP, stores counts in the database, and caps sign-ups per IP per day", () => {
    const { rateLimit, advanced, hooks } = auth().options;
    expect(advanced?.ipAddress?.ipAddressHeaders).toEqual(["x-kairos-client-ip"]);
    expect(rateLimit).toMatchObject({ enabled: true, storage: "database", window: 60, max: 60 });
    expect(rateLimit?.customRules).toMatchObject({
      "/sign-in/email": { window: 60, max: 20 },
      "/sign-up/email": { window: 86_400, max: 3 },
      "/email-otp/send-verification-otp": { window: 3_600, max: 10 },
    });
    expect(hooks?.before).toBeTypeOf("function");
  });
});

describe("limitByEmail", () => {
  const signIn = (email: string) => limitByEmail("/sign-in/email", { email, password: "x" });

  it("allows 5 password sign-ins a minute per address, whatever the case or +tag, then refuses with 429", async () => {
    for (const email of ["a@x.io", "A@x.io", " a+1@x.io", "a+2@X.io", "a@x.io"]) await signIn(email);
    await expect(signIn("a@x.io")).rejects.toMatchObject({ statusCode: 429 });
    await expect(signIn("b@x.io")).resolves.toBeUndefined();
  });

  it("stores only a hash of the address", async () => {
    await signIn("someone@example.com");
    expect([...counts.keys()].join()).not.toMatch(/someone|example/);
  });

  it("shares one bucket across every path that mails a code: 3 per 10 minutes", async () => {
    await limitByEmail("/email-otp/send-verification-otp", { email: "c@x.io", type: "sign-in" });
    await limitByEmail("/email-otp/request-password-reset", { email: "c@x.io" });
    await limitByEmail("/forget-password/email-otp", { email: "c@x.io" });
    await expect(limitByEmail("/send-verification-email", { email: "c@x.io" })).rejects.toMatchObject({ statusCode: 429 });
  });


  it("allows 10 code sign-in tries a day per address, from any IP, then refuses with 429", async () => {
    const tryCode = (email: string) => limitByEmail("/sign-in/email-otp", { email, otp: "000000" });
    for (let i = 0; i < 10; i++) await tryCode(i % 2 ? "e@x.io" : "E+t@x.io");
    await expect(tryCode("e@x.io")).rejects.toMatchObject({ statusCode: 429 });
    await expect(tryCode("f@x.io")).resolves.toBeUndefined();
  });
  it("ignores other paths and bodies without an email", async () => {
    await limitByEmail("/get-session", { email: "d@x.io" });
    await limitByEmail("/sign-in/email", undefined);
    expect(counts.size).toBe(0);
  });
});

describe("sign-up channel options (T-009)", () => {
  it("closes password sign-up, lets email-code sign-in create accounts, and limits code guesses per IP", () => {
    const { emailAndPassword, rateLimit, plugins } = auth().options;
    expect(emailAndPassword).toMatchObject({ enabled: true, disableSignUp: true });
    expect(rateLimit?.customRules?.["/sign-in/email-otp"]).toEqual({ window: 60, max: 20 });
    const otp = plugins?.find((p) => p.id === "email-otp") as { options?: { disableSignUp?: boolean } } | undefined;
    expect(otp?.options?.disableSignUp).toBeFalsy();
  });

  it("re-opens password sign-up when AUTH_CREDENTIAL_SIGNUP=1 (rollback switch)", async () => {
    vi.resetModules();
    process.env.AUTH_CREDENTIAL_SIGNUP = "1";
    try {
      const fresh = await import("../src/lib/auth");
      expect(fresh.auth().options.emailAndPassword?.disableSignUp).toBe(false);
    } finally {
      delete process.env.AUTH_CREDENTIAL_SIGNUP;
      vi.resetModules();
    }
  });
});

describe("limitSignUp (farming cap at user creation)", () => {
  const ctx = (ip: string | null, path = "/sign-in/email-otp", params?: Record<string, string>) => ({
    path,
    params,
    headers: new Headers(ip === null ? {} : { "x-kairos-client-ip": ip }),
  });
  const google = (ip: string) => ctx(ip, "/callback/:id", { id: "google" });

  it("allows 3 email-code accounts per IP, then throws 429 signup_cap_reached", async () => {
    for (let i = 0; i < 3; i++) await limitSignUp(ctx("198.51.100.7"));
    await expect(limitSignUp(ctx("198.51.100.7"))).rejects.toMatchObject({ statusCode: 429, body: { code: "signup_cap_reached" } });
    await expect(limitSignUp(ctx("198.51.100.8"))).resolves.toBeUndefined();
  });

  it("gives Google's callback its own bucket of 10, apart from the code bucket", async () => {
    for (let i = 0; i < 3; i++) await limitSignUp(ctx("198.51.100.9"));
    for (let i = 0; i < 10; i++) await limitSignUp(google("198.51.100.9"));
    await expect(limitSignUp(google("198.51.100.9"))).rejects.toMatchObject({ statusCode: 429, body: { code: "signup_cap_reached" } });
    await expect(limitSignUp(ctx("198.51.100.9"))).rejects.toMatchObject({ statusCode: 429 });
  });

  it("puts every other creation path (password sign-up, id-token sign-in) in the strict bucket of 3", async () => {
    await limitSignUp(ctx("198.51.100.10", "/sign-up/email"));
    await limitSignUp(ctx("198.51.100.10", "/sign-in/social"));
    await limitSignUp(ctx("198.51.100.10", "/callback/:id", { id: "github" }));
    await expect(limitSignUp(ctx("198.51.100.10"))).rejects.toMatchObject({ statusCode: 429 });
  });

  it("fails closed without a resolvable IP: one shared bucket of 3, Google included", async () => {
    await limitSignUp(null);
    await limitSignUp(ctx("unknown"));
    await limitSignUp(ctx(null, "/callback/:id", { id: "google" }));
    await expect(limitSignUp(ctx(""))).rejects.toMatchObject({ statusCode: 429 });
    expect([...counts.keys()]).toEqual(["signup_ip:unknown"]);
  });

  it("keys IPv6 by its /56, so rotating addresses in one allocation does not open new buckets", async () => {
    for (let i = 1; i <= 3; i++) await limitSignUp(ctx(`2001:db8:0:1::${i}`));
    await expect(limitSignUp(ctx("2001:db8:0:2::99"))).rejects.toMatchObject({ statusCode: 429 });
  });
});
