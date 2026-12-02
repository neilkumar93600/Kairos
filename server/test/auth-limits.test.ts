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

const { auth, beforeAuthEndpoint, limitByEmail, limitSignUp, newUserFields } = await import("../src/lib/auth");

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

  it("allows 10 code tries a day per address and IP, whatever the case or +tag, then refuses with 429", async () => {
    const tryCode = (email: string, ip: string) => limitByEmail("/sign-in/email-otp", { email, otp: "000000" }, ip);
    for (let i = 0; i < 10; i++) await tryCode(i % 2 ? "e@x.io" : "E+t@x.io", "198.51.100.1");
    await expect(tryCode("e@x.io", "198.51.100.1")).rejects.toMatchObject({ statusCode: 429 });
    await expect(tryCode("e@x.io", "198.51.100.2")).resolves.toBeUndefined();
    await expect(tryCode("f@x.io", "198.51.100.1")).resolves.toBeUndefined();
  });

  it("shares that budget across every code-checking route, under a ceiling of 30 a day per address", async () => {
    const paths = ["/sign-in/email-otp", "/email-otp/check-verification-otp", "/email-otp/verify-email", "/email-otp/reset-password"];
    for (let i = 0; i < 30; i++) await limitByEmail(paths[i % 4]!, { email: "g@x.io", otp: "1" }, `198.51.100.${10 + (i % 3)}`);
    await expect(limitByEmail("/email-otp/check-verification-otp", { email: "g@x.io", otp: "1" }, "198.51.100.99")).rejects.toMatchObject({ statusCode: 429 });
  });

  it("keys code tries by IPv6 /48, so /56 subnets of one allocation share a bucket", async () => {
    const tryCode = (ip: string) => limitByEmail("/sign-in/email-otp", { email: "h@x.io", otp: "1" }, ip);
    for (let i = 0; i < 10; i++) await tryCode(`2001:db8:1:${(i * 256).toString(16)}::1`);
    await expect(tryCode("2001:db8:1:ff00::1")).rejects.toMatchObject({ statusCode: 429 });
    await expect(tryCode("2001:db8:2::1")).resolves.toBeUndefined();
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

  it("keys IPv6 by its /48, so rotating /56 or /64 subnets in one allocation does not open new buckets", async () => {
    for (const ip of ["2001:db8:7:100::1", "2001:db8:7:200::1", "2001:db8:7:ff00::1"]) await limitSignUp(ctx(ip));
    await expect(limitSignUp(ctx("2001:db8:7:1234::99"))).rejects.toMatchObject({ statusCode: 429 });
    await expect(limitSignUp(ctx("2001:db8:8::1"))).resolves.toBeUndefined();
  });
});

describe("beforeAuthEndpoint (appsec R1 M2, INV-6)", () => {
  it("refuses client-chosen OAuth scopes on social sign-in and linking with 400 scopes_not_allowed", async () => {
    const scopes = ["https://www.googleapis.com/auth/gmail.readonly"];
    for (const path of ["/sign-in/social", "/link-social"]) {
      await expect(beforeAuthEndpoint({ path, body: { provider: "google", scopes } })).rejects.toMatchObject({ statusCode: 400, body: { code: "scopes_not_allowed" } });
      await expect(beforeAuthEndpoint({ path, body: { provider: "google", scopes: [] } })).rejects.toMatchObject({ statusCode: 400 });
      await expect(beforeAuthEndpoint({ path, body: { provider: "google" } })).resolves.toBeUndefined();
    }
  });

  it("passes the resolved client IP to the per-email limits", async () => {
    const headers = new Headers({ "x-kairos-client-ip": "198.51.100.77" });
    await beforeAuthEndpoint({ path: "/sign-in/email-otp", body: { email: "h@x.io", otp: "1" }, headers });
    expect([...counts.keys()].some((k) => k.startsWith("auth_otp_verify_email_ip:") && k.endsWith(":198.51.100.77"))).toBe(true);
  });
});

describe("newUserFields (appsec R1 L1)", () => {
  it("blanks name and image on every creation path but Google's callback", () => {
    expect(newUserFields({ path: "/sign-in/email-otp" })).toEqual({ name: "", image: null });
    expect(newUserFields({ path: "/sign-up/email" })).toEqual({ name: "", image: null });
    expect(newUserFields(null)).toEqual({ name: "", image: null });
    expect(newUserFields({ path: "/callback/:id", params: { id: "google" } })).toBeNull();
  });
});
