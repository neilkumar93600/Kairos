import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/client";
import { closeTestDbs, hasTestDb, resetDb, seedUser, testDb, testDbUrl } from "./helpers/test-db";

/**
 * The real Better Auth instance (lib/auth.ts) against a throwaway Postgres: email+OTP, Google, linking policy,
 * token encryption and reset revocation. Google's token endpoint is stubbed; mail goes to MAIL_SINK_FILE.
 * Skipped unless TEST_DATABASE_URL is set. Password sign-up is closed (T-009), so password accounts are seeded as the
 * existing accounts they stand for; passwordSignUpOpen() plays AUTH_CREDENTIAL_SIGNUP=1 where a test needs the route.
 */

const WEB = "http://localhost:3000"; // WEB_ORIGIN and BETTER_AUTH_URL in test/setup-env.ts
const mailDir = mkdtempSync(join(tmpdir(), "kairos-auth-mail-"));
const sink = join(mailDir, "mail.jsonl");

// Before anything can call env() or db().
if (hasTestDb) process.env.DATABASE_URL = testDbUrl("auth");
process.env.GOOGLE_CLIENT_ID = "test-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.MAIL_SINK_FILE = sink;

const { createApp } = await import("../src/app");
const { auth, authGateway } = await import("../src/lib/auth");
const { closeDb } = await import("../src/db/client");
const schema = await import("../src/db/schema");

const PASSWORD = "correct-horse-battery";
const GOOGLE_ACCESS = "ya29.plain-access-token";
const GOOGLE_REFRESH = "1//plain-refresh-token";

/** Each request gets its own client address, so Better Auth's per-IP buckets (3 per 10 s) never trip between tests. */
let ipSeq = 0;
const nextIp = () => `10.0.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

function lastCode(email: string, tag: string): string {
  if (!existsSync(sink)) throw new Error("no mail sent");
  const mail = readFileSync(sink, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { to: string; tag?: string; text: string });
  const hit = mail.filter((m) => m.to === email && m.tag === tag).at(-1);
  const code = hit?.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`no ${tag} code for ${email}`);
  return code;
}

/** An unsigned id token: Better Auth's Google provider decodes the token it gets from the (stubbed) token endpoint. */
function idToken(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://accounts.google.com", aud: "test-google-client", iat: now, exp: now + 3600, ...claims })}.sig`;
}

describe.skipIf(!hasTestDb)("Better Auth end to end", () => {
  let tdb: Db;
  let app: ReturnType<typeof createApp>;
  let googleClaims: Record<string, unknown>;
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    tdb = await testDb("auth");
    await resetDb(tdb);
    app = createApp({ auth: authGateway(), corsOrigins: [WEB], csrfOrigins: [WEB], healthChecks: {} });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: GOOGLE_ACCESS, refresh_token: GOOGLE_REFRESH, id_token: idToken(googleClaims), expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) return realFetch(input, init);
      throw new Error(`unexpected network call to ${url}`);
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    if (tdb) await resetDb(tdb);
    await closeDb();
    await closeTestDbs();
    rmSync(mailDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await resetDb(tdb);
  });

  const post = (agent: ReturnType<typeof request.agent>, path: string, body: object) =>
    agent.post(`/api/auth${path}`).set("origin", WEB).set("x-forwarded-for", nextIp()).send(body);

  async function signUp(agent: ReturnType<typeof request.agent>, email: string, password = PASSWORD) {
    return post(agent, "/sign-up/email", { email, password, name: "Test User" });
  }

  /** Runs `fn` as if AUTH_CREDENTIAL_SIGNUP=1: Better Auth reads the option on every request. */
  async function passwordSignUpOpen<T>(fn: () => Promise<T>): Promise<T> {
    const options = auth().options.emailAndPassword!;
    options.disableSignUp = false;
    try {
      return await fn();
    } finally {
      options.disableSignUp = true;
    }
  }

  /** An existing email + password account (made before T-009 closed password sign-up), with its credential row. */
  async function seedPasswordUser(email: string, emailVerified = true): Promise<string> {
    const id = randomUUID();
    await tdb.insert(schema.user).values({ id, name: "Test User", email, emailVerified });
    const password = await (await auth().$context).password.hash(PASSWORD);
    await tdb.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password });
    return id;
  }

  /** Asks for a sign-in code (from any address), then signs in with it from `ip`: the address the account is born at. */
  async function codeSignIn(agent: ReturnType<typeof request.agent>, email: string, ip = nextIp()) {
    expect((await post(agent, "/email-otp/send-verification-otp", { email, type: "sign-in" })).status).toBe(200);
    return agent.post("/api/auth/sign-in/email-otp").set("origin", WEB).set("x-forwarded-for", ip).send({ email, otp: lastCode(email, "otp-sign-in") });
  }

  /** Starts the Google flow and completes the callback as Google would, with `claims` in the id token, from `ip`. */
  async function googleSignIn(agent: ReturnType<typeof request.agent>, claims: Record<string, unknown>, ip = nextIp()) {
    googleClaims = claims;
    const start = await post(agent, "/sign-in/social", { provider: "google", callbackURL: "/dashboard" });
    expect(start.status).toBe(200);
    const authorize = new URL(start.body.url);
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${WEB}/api/auth/callback/google`);
    // INV-6: sign-in scopes only, never a mailbox scope.
    expect(authorize.searchParams.get("scope")?.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    return agent
      .get(`/api/auth/callback/google?code=test-code&state=${encodeURIComponent(authorize.searchParams.get("state")!)}`)
      .set("x-forwarded-for", ip);
  }

  const grantsOf = (userId: string) =>
    tdb.select().from(schema.creditLedger).where(and(eq(schema.creditLedger.userId, userId), eq(schema.creditLedger.reason, "free_grant")));

  const accountsOf = (userId: string) => tdb.select().from(schema.account).where(eq(schema.account.userId, userId));
  const sessionsOf = (userId: string) => tdb.select().from(schema.session).where(eq(schema.session.userId, userId));
  const userByEmail = async (email: string) => (await tdb.select().from(schema.user).where(eq(schema.user.email, email)))[0];

  it("does not link Google to an unverified password account for the same email (pre-hijack)", async () => {
    const email = "victim@test.local";
    await seedPasswordUser(email, false); // a squatter's pre-registration, never verified
    const squatted = await userByEmail(email);
    expect(squatted?.emailVerified).toBe(false);

    const victim = request.agent(app);
    const callback = await googleSignIn(victim, { sub: "google-victim", email, email_verified: true, name: "Victim" });
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toContain("account_not_linked");

    expect((await accountsOf(squatted!.id)).map((a) => a.providerId)).toEqual(["credential"]);
    expect(await sessionsOf(squatted!.id)).toHaveLength(0);
    expect(await tdb.select().from(schema.account).where(eq(schema.account.providerId, "google"))).toHaveLength(0);
  });

  it("links Google to a verified account and stores the OAuth tokens encrypted", async () => {
    const userId = await seedUser(tdb);
    const email = `${userId}@test.local`;
    const agent = request.agent(app);
    const callback = await googleSignIn(agent, { sub: "google-owner", email, email_verified: true, name: "Owner" });
    expect(callback.status).toBe(302);
    expect(callback.headers.location).not.toContain("error");

    const [google] = await tdb
      .select()
      .from(schema.account)
      .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "google")));
    expect(google?.accountId).toBe("google-owner");
    expect(google?.accessToken).toBeTruthy();
    expect(google?.accessToken).not.toContain(GOOGLE_ACCESS);
    expect(google?.refreshToken).not.toContain(GOOGLE_REFRESH);
    expect(await sessionsOf(userId)).toHaveLength(1);
  });

  // Better Auth does not encrypt id_token (a signed JWT carrying email and sub), and nothing reads it after the callback.
  it("never stores Google's id token, on first link or on a later sign-in", async () => {
    const userId = await seedUser(tdb);
    const email = `${userId}@test.local`;
    const googleRow = async () =>
      (await tdb.select().from(schema.account).where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "google"))))[0];

    expect((await googleSignIn(request.agent(app), { sub: "google-idt", email, email_verified: true, name: "Owner" })).status).toBe(302);
    expect((await googleRow())?.idToken).toBeNull();

    expect((await googleSignIn(request.agent(app), { sub: "google-idt", email, email_verified: true, name: "Owner" })).status).toBe(302);
    const row = await googleRow();
    expect(row?.accessToken).toBeTruthy();
    expect(row?.idToken).toBeNull();
  });

  it("refuses a password longer than 128 characters", async () => {
    const res = await passwordSignUpOpen(() => signUp(request.agent(app), "long@test.local", "p".repeat(129)));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("PASSWORD_TOO_LONG");
    expect(await userByEmail("long@test.local")).toBeUndefined();
  });

  it("signs out every session when the password is reset by email code", async () => {
    const email = "reset@test.local";
    const agent = request.agent(app);
    await seedPasswordUser(email);
    const signedIn = await post(agent, "/sign-in/email", { email, password: PASSWORD });
    expect(signedIn.status).toBe(200);
    expect((await agent.get("/api/me")).status).toBe(200);
    const user = await userByEmail(email);
    expect((await sessionsOf(user!.id)).length).toBeGreaterThan(0);

    const other = request.agent(app);
    expect((await post(other, "/email-otp/send-verification-otp", { email, type: "forget-password" })).status).toBe(200);
    const reset = await post(other, "/email-otp/reset-password", { email, otp: lastCode(email, "otp-forget-password"), password: "another-long-password" });
    expect(reset.status).toBe(200);

    expect(await sessionsOf(user!.id)).toHaveLength(0);
    expect((await agent.get("/api/me")).status).toBe(401);
  });

  it("refuses a real session created 25 hours ago on a session-fresh route, and accepts it on an ordinary one", async () => {
    const email = "stale@test.local";
    const agent = request.agent(app);
    await seedPasswordUser(email);
    expect((await post(agent, "/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    const user = await userByEmail(email);
    const portal = () => agent.post("/api/billing/portal").set("origin", WEB).send({});
    expect((await portal()).body.error?.code).not.toBe("reauth_required");

    await tdb.update(schema.session).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(schema.session.userId, user!.id));
    const stale = await portal();
    expect(stale.status).toBe(403);
    expect(stale.body.error).toMatchObject({ code: "reauth_required", details: { maxAgeSec: 86_400 } });
    expect((await agent.get("/api/me")).status).toBe(200);
  });

  // WP-03: Better Auth's limiter in auth_rate_limit keyed by the resolved client IP, and the per-email limits in rate_limits.
  it("refuses password sign-up while AUTH_CREDENTIAL_SIGNUP is off, and allows it when the switch is on", async () => {
    const closed = await signUp(request.agent(app), "pw-closed@test.local");
    expect(closed.status).toBe(400);
    expect(closed.body.code).toBe("EMAIL_PASSWORD_SIGN_UP_DISABLED");
    expect(await userByEmail("pw-closed@test.local")).toBeUndefined();

    expect((await passwordSignUpOpen(() => signUp(request.agent(app), "pw-open@test.local"))).status).toBe(200);
    expect(await userByEmail("pw-open@test.local")).toBeDefined();
  });

  it("creates a verified account with a blank name by email code, and bootstraps it with one free grant", async () => {
    const email = "newcode@test.local";
    const agent = request.agent(app);
    const res = await codeSignIn(agent, email);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email, emailVerified: true, name: "" });
    expect((await agent.get("/api/me")).status).toBe(200);

    const created = await userByEmail(email);
    await vi.waitFor(async () => expect(await grantsOf(created!.id)).toHaveLength(1));
    const [sub] = await tdb.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, created!.id));
    expect(sub?.plan).toBe("free");

    // A later code sign-in is not a new account: no second grant (INV-5).
    expect((await codeSignIn(request.agent(app), email)).status).toBe(200);
    expect(await grantsOf(created!.id)).toHaveLength(1);
    expect(await tdb.select().from(schema.user)).toHaveLength(1);
  });

  // D-25 at user creation (T-009): the cap counts accounts born, keyed by the resolved client IP.
  it("caps email-code accounts at 3 a day per client IP, whatever X-Forwarded-For prefix the caller sends", async () => {
    const from = (ip: string, i: number) => codeSignIn(request.agent(app), `farm-${i}@test.local`, `10.66.0.${i}, ${ip}`);
    for (let i = 0; i < 3; i++) expect((await from("198.51.100.20", i)).status).toBe(200);

    const fourth = await from("198.51.100.20", 3);
    expect(fourth.status).toBe(429);
    expect(fourth.body).toMatchObject({ code: "signup_cap_reached" });
    expect(await userByEmail("farm-3@test.local")).toBeUndefined();
    expect(await tdb.select().from(schema.creditLedger)).toHaveLength(3);

    expect((await from("198.51.100.21", 4)).status).toBe(200);
  });

  it("caps Google accounts at 10 a day per client IP, in a bucket of their own", async () => {
    const ip = "198.51.100.30";
    for (let i = 0; i < 3; i++) expect((await codeSignIn(request.agent(app), `code-${i}@test.local`, ip)).status).toBe(200);
    for (let i = 0; i < 10; i++) {
      const res = await googleSignIn(request.agent(app), { sub: `g-${i}`, email: `g-${i}@test.local`, email_verified: true, name: "G" }, ip);
      expect(res.status).toBe(302);
      expect(res.headers.location).not.toContain("error");
    }
    const eleventh = await googleSignIn(request.agent(app), { sub: "g-10", email: "g-10@test.local", email_verified: true, name: "G" }, ip);
    expect(eleventh.status).toBe(302);
    expect(new URL(eleventh.headers.location!, WEB).searchParams.get("error")).toBe("signup_cap_reached");
    expect(await userByEmail("g-10@test.local")).toBeUndefined();
    expect(await tdb.select().from(schema.creditLedger)).toHaveLength(13);
  });

  it("signs an existing password user in by password and by code, without a new account", async () => {
    const email = "codein@test.local";
    const userId = await seedPasswordUser(email);
    expect((await post(request.agent(app), "/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    const other = request.agent(app);
    expect((await codeSignIn(other, email)).status).toBe(200);
    expect((await other.get("/api/me")).body).toMatchObject({ user: { id: userId } });
    expect(await tdb.select().from(schema.user)).toHaveLength(1);
    expect(await grantsOf(userId)).toHaveLength(0);
  });

  it("strips the password and sessions of an unverified row when its email is proven by code (pre-hijack)", async () => {
    const email = "squat@test.local";
    const userId = await seedPasswordUser(email, false);
    await tdb.insert(schema.session).values({ id: randomUUID(), token: randomUUID(), userId, expiresAt: new Date(Date.now() + 3_600_000) });

    const owner = request.agent(app);
    expect((await codeSignIn(owner, email)).status).toBe(200);
    expect((await userByEmail(email))?.emailVerified).toBe(true);
    expect(await accountsOf(userId)).toHaveLength(0);
    expect(await sessionsOf(userId)).toHaveLength(1); // only the owner's new session
    expect((await post(request.agent(app), "/sign-in/email", { email, password: PASSWORD })).status).toBe(401);
  });

  /** A wrong code against `email` on one of the four code-checking routes, from `ip`. */
  const guess = (path: string, email: string, ip = nextIp()) =>
    request(app)
      .post(`/api/auth${path}`)
      .set("origin", WEB)
      .set("x-forwarded-for", ip)
      .send({ email, otp: "000000", type: "sign-in", password: "another-long-password" });

  it("limits code sign-in to 20 tries a minute per IP across addresses", async () => {
    const ip = "198.51.100.40";
    for (let i = 0; i < 20; i++) expect((await guess("/sign-in/email-otp", `spray-${i}@test.local`, ip)).status).toBe(400);
    expect((await guess("/sign-in/email-otp", "spray-20@test.local", ip)).status).toBe(429);
  });

  // appsec R1 H1: check-verification-otp checks a code without using it up, so it was a free oracle beside sign-in.
  it("counts guesses on every code-checking route in one per-email bucket", async () => {
    const email = "oracle@test.local";
    const ip = "198.51.100.50";
    // 3 per route stays under the email-otp plugin's own 3-a-minute per-IP rules, so only the per-email cap can refuse.
    const paths = ["/email-otp/check-verification-otp", "/email-otp/verify-email", "/email-otp/reset-password"].flatMap((p) => [p, p, p]);
    for (const path of [...paths, "/sign-in/email-otp"]) expect((await guess(path, email, ip)).status).toBe(400);
    const eleventh = await guess("/sign-in/email-otp", email, ip);
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.message).toBe("Too many attempts for this email. Try again later.");
  });

  // appsec R1 M1: a code-only account has no password to fall back on, so one attacker IP must not lock its owner out.
  it("keys the code-guess limit on email + IP (10 a day), under a 30-a-day ceiling per email", async () => {
    const email = "owner@test.local";
    await seedPasswordUser(email);
    const attacker = "198.51.100.60";
    for (let i = 0; i < 10; i++) expect((await guess("/sign-in/email-otp", email, attacker)).status).toBe(400);
    expect((await guess("/sign-in/email-otp", "Owner+x@test.local", attacker)).status).toBe(429);

    // The owner, on another network, still signs in by code (attempt 11 against the ceiling).
    expect((await codeSignIn(request.agent(app), email, "198.51.100.61")).status).toBe(200);

    // Attempts 12..30 from other addresses still run; the 31st is refused wherever it comes from.
    for (let i = 0; i < 19; i++) expect((await guess("/sign-in/email-otp", email)).status).toBe(400);
    expect((await guess("/sign-in/email-otp", email)).status).toBe(429);
  });

  // appsec R1 M2 (INV-6): sign-in scopes only; a client must not widen Google's consent to the mailbox.
  it("refuses extra OAuth scopes on social sign-in and on linking", async () => {
    const gmail = ["https://www.googleapis.com/auth/gmail.readonly"];
    const signIn = await post(request.agent(app), "/sign-in/social", { provider: "google", callbackURL: "/dashboard", scopes: gmail });
    expect(signIn.status).toBe(400);
    expect(signIn.body.code).toBe("scopes_not_allowed");

    const email = "linker@test.local";
    await seedPasswordUser(email);
    const agent = request.agent(app);
    expect((await post(agent, "/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    const link = await post(agent, "/link-social", { provider: "google", callbackURL: "/settings", scopes: gmail });
    expect(link.status).toBe(400);
    expect(link.body.code).toBe("scopes_not_allowed");
    expect((await post(agent, "/link-social", { provider: "google", callbackURL: "/settings" })).status).toBe(200);
  });

  // appsec R1 L1: the name is asked on onboarding O6; nothing the client sends at creation is stored.
  it("stores a blank name and no image on code sign-up, whatever the body says", async () => {
    const email = "zwsp@test.local";
    expect((await post(request.agent(app), "/email-otp/send-verification-otp", { email, type: "sign-in" })).status).toBe(200);
    const res = await post(request.agent(app), "/sign-in/email-otp", { email, otp: lastCode(email, "otp-sign-in"), name: "​", image: "https://tracker.example/p.gif" });
    expect(res.status).toBe(200);
    const created = await userByEmail(email);
    expect(created).toMatchObject({ name: "", image: null });
  });

  it("answers a sign-in code request the same for a known and an unknown address", async () => {
    await seedPasswordUser("known@test.local");
    const send = (email: string) => post(request.agent(app), "/email-otp/send-verification-otp", { email, type: "sign-in" });
    const known = await send("known@test.local");
    const unknown = await send("unknown@test.local");
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    expect(known.status).toBe(200);
  });

  it("limits password sign-ins to 5 a minute per email, even from a new address each time", async () => {
    const attempt = () => post(request.agent(app), "/sign-in/email", { email: "Target@test.local", password: "wrong-password-123" });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
    expect((await post(request.agent(app), "/sign-in/email", { email: "other@test.local", password: "wrong-password-123" })).status).toBe(401);
  });

  it("mails at most 3 codes per 10 minutes to one address, from any address", async () => {
    const send = (email: string) => post(request.agent(app), "/email-otp/send-verification-otp", { email, type: "sign-in" });
    for (const email of ["inbox@test.local", "Inbox@test.local", "inbox+x@test.local"]) expect((await send(email)).status).toBe(200);
    expect((await send("inbox@test.local")).status).toBe(429);
  });

  it("passes scripts/smoke.mjs against a local API (code sign-in, /api/me, Google redirect, passwordless delete)", async () => {
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const script = fileURLToPath(new URL("../../scripts/smoke.mjs", import.meta.url));
      const { stdout } = await promisify(execFile)(process.execPath, [script], {
        env: { ...process.env, SMOKE_BASE_URL: `http://127.0.0.1:${port}`, SMOKE_WEB_ORIGIN: WEB, SMOKE_MAIL_SINK: sink },
        timeout: 30_000,
      });
      expect(stdout).toContain("sign in by code ok");
      expect(stdout).toContain("GET /api/me ok");
      expect(stdout).toContain("google redirect ok");
      expect(stdout).toMatch(/smoke passed/);
      expect(await tdb.select().from(schema.user)).toHaveLength(0); // the script deletes its user

    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("deletes its user when a step after the code sign-in fails, and exits non-zero", async () => {
    const real = authGateway();
    // /api/me answers 401 while Better Auth itself works, so the run fails after the account is created.
    const broken = createApp({ auth: { handler: real.handler, getSession: async () => null }, corsOrigins: [WEB], healthChecks: {} });
    const server = broken.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const script = fileURLToPath(new URL("../../scripts/smoke.mjs", import.meta.url));
      const run = promisify(execFile)(process.execPath, [script], {
        env: { ...process.env, SMOKE_BASE_URL: `http://127.0.0.1:${port}`, SMOKE_WEB_ORIGIN: WEB, SMOKE_MAIL_SINK: sink },
        timeout: 30_000,
      });
      const failed = (await run.then(() => null, (err: { code?: number; stderr?: string }) => err))!;
      expect(failed?.code).toBe(1);
      expect(failed.stderr).toContain("FAIL GET /api/me");
      expect(failed.stderr).toMatch(/cleanup: deleted smoke-/);
      expect(await tdb.select().from(schema.user)).toHaveLength(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
