import type { AuthProvider } from "@auto-career/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer, emailOTP, oneTimeToken } from "better-auth/plugins";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { eq, sql } from "drizzle-orm";
import { ipKeyGenerator } from "express-rate-limit";
import { db, schema, type Db } from "../db/client";
import { CLIENT_IP_HEADER } from "../middleware/client-ip";
import { hit } from "../middleware/rate-limit";
import { cancelBillingForDeletedUser } from "../services/billing-events";
import { bootstrapUser } from "../services/bootstrap";
import { emailHashIfKeyed, eraseUser, normalizeEmail, tombstoneStore } from "../services/erasure";
import { INLINE_REQUEST, stripe } from "../services/stripe";
import { env, type Env } from "./env";
import { logger, logUserHash } from "./logger";
import { mailErrorCode, sendEmail } from "./mailer";

const OTP_SUBJECTS = {
  "sign-in": "Your Kairos sign-in code",
  "email-verification": "Verify your email for Kairos",
  "forget-password": "Reset your Kairos password",
  "change-email": "Confirm your new email for Kairos",
} as const;

/** `perIp`: the bucket is per address and client IP (IPv6 /48), so one network cannot use up another's tries. */
type EmailLimit = [bucket: string, max: number, windowMs: number, perIp?: "perIp"];
/** Every path that mails a code shares one bucket per address: it protects the inbox, not the endpoint. */
const CODE_MAIL: EmailLimit[] = [["auth_otp_send_email", 3, 600_000]];
/**
 * Every path that checks a code shares one budget per address (appsec R1 H1: check-verification-otp checks without using
 * the code up). 10 a day per address and IP, so an attacker's network cannot lock a code-only owner out (M1), under a
 * ceiling of 30 a day per address from all networks. Each code also allows only 5 tries. Every attempt counts.
 */
const CODE_CHECK: EmailLimit[] = [
  ["auth_otp_verify_email_ip", 10, 86_400_000, "perIp"],
  ["auth_otp_verify_email", 30, 86_400_000],
];
const EMAIL_LIMITS: Record<string, EmailLimit[]> = {
  "/sign-in/email": [["auth_signin_email", 5, 60_000], ["auth_signin_email_hour", 20, 3_600_000]],
  "/sign-in/email-otp": CODE_CHECK,
  "/email-otp/check-verification-otp": CODE_CHECK,
  "/email-otp/verify-email": CODE_CHECK,
  "/email-otp/reset-password": CODE_CHECK,
  "/email-otp/send-verification-otp": CODE_MAIL,
  "/email-otp/request-password-reset": CODE_MAIL,
  "/forget-password/email-otp": CODE_MAIL,
  "/send-verification-email": CODE_MAIL,
};

/** A client IP as a limiter key: IPv4 as is, IPv6 by its /`v6Prefix`; null when it is not an IP. */
function ipBucket(raw: string | null | undefined, v6Prefix: number): string | null {
  return raw && isIP(raw) ? ipKeyGenerator(raw, v6Prefix) : null;
}

/** Social sign-in and linking take only the provider's default sign-in scopes (INV-6, appsec R1 M2). */
const SCOPED_PATHS = new Set(["/sign-in/social", "/link-social"]);

/**
 * Runs before every Better Auth endpoint: refuses client-chosen OAuth scopes, then applies the per-email limits.
 * `scopes` on these routes adds to or replaces Google's openid/email/profile, e.g. a mailbox read scope.
 */
export async function beforeAuthEndpoint(ctx: { path: string; body?: unknown; headers?: Headers }): Promise<void> {
  if (SCOPED_PATHS.has(ctx.path) && ctx.body && typeof ctx.body === "object" && "scopes" in ctx.body) {
    throw new APIError("BAD_REQUEST", { code: "scopes_not_allowed", message: "Extra sign-in scopes are not allowed." });
  }
  await limitByEmail(ctx.path, ctx.body, ctx.headers?.get(CLIENT_IP_HEADER));
}

/**
 * The rate_limits key of an address: a keyed hash of the normalized address (WP-25), so the table never holds an address
 * nor a hash anyone can reverse with a list of addresses; case, a +tag and Gmail dots do not open a new bucket. Unkeyed
 * only in development.
 */
export function emailLimitId(email: string): string {
  const normal = normalizeEmail(email);
  return emailHashIfKeyed(normal) ?? createHash("sha256").update(normal).digest("hex");
}

/**
 * Per-email limits that Better Auth's ip+path limiter cannot express (05-api 6.4, CISO mustFix 4): password guessing
 * against one account from many addresses, and mail bombing one inbox with codes. Counts live in rate_limits.
 * Fails closed: if the count cannot be taken, the request fails. `clientIp` is x-kairos-client-ip; an unresolvable one
 * shares the "unknown" bucket. Buckets run in order and stop at the first refusal.
 */
export async function limitByEmail(path: string, body: unknown, clientIp?: string | null): Promise<void> {
  const limits = EMAIL_LIMITS[path];
  const email = (body as { email?: unknown } | undefined)?.email;
  if (!limits || typeof email !== "string") return;
  const id = emailLimitId(email);
  for (const [bucket, max, windowMs, perIp] of limits) {
    // /48, like the sign-up cap: one free /48 holds 256 /56s, enough to burn an owner's daily ceiling (appsec R1 M1).
    const key = perIp ? `${bucket}:${id}:${ipBucket(clientIp, 48) ?? "unknown"}` : `${bucket}:${id}`;
    if ((await hit(key, windowMs)).count > max) {
      throw new APIError("TOO_MANY_REQUESTS", { message: "Too many attempts for this email. Try again later." });
    }
  }
}

/**
 * Sends a sign-in or verification code inline, on the transactional stream (never queued). An address Postmark holds
 * inactive (406: bounced, complained, suppressed) answers 422 `email_undeliverable`, so the web can say "we cannot
 * deliver to this address" instead of a generic failure; any other error stays a 500.
 */
export async function sendCode(to: string, subject: string, text: string, tag: string): Promise<void> {
  try {
    await sendEmail({ to, subject, text, tag });
  } catch (err) {
    if (mailErrorCode(err) === "postmark_406") {
      throw new APIError("UNPROCESSABLE_ENTITY", { code: "email_undeliverable", message: "We cannot deliver email to this address. Check it, or use another." });
    }
    throw err;
  }
}

/** Accounts one client IP may create in 24 hours (D-25, T-009): Google gets more room for campus and mobile NAT. */
export const SIGN_UP_CAPS = { google: 10, other: 3 } as const;

/** The part of Better Auth's endpoint context the sign-up cap reads; null when a user is created outside an endpoint. */
export interface SignUpContext {
  path?: string;
  params?: Record<string, string | undefined>;
  headers?: Headers;
}

const isGoogleCallback = (context: SignUpContext | null) => !!context?.path?.startsWith("/callback/") && context.params?.id === "google";

/**
 * What a new account stores from the request (appsec R1 L1): nothing the client typed. The name is asked on onboarding
 * O6, so code and password sign-ups start with name "" and no image whatever the body says. Google's callback keeps the
 * name and picture Google returned (the O6 prefill, T-009 Q8): they come from the provider, not the client.
 */
export function newUserFields(context: SignUpContext | null): { name: string; image: null } | null {
  return isGoogleCallback(context) ? null : { name: "", image: null };
}

/**
 * The free-credit farming cap (D-25), counted where every account is born: Better Auth's user.create.before, so email
 * code, Google and (when re-opened) password sign-up are all covered. Google's OAuth callback has its own bucket of 10;
 * every other path shares one bucket of 3. The window is 24 hours from the first creation (hit()'s fixed window). IPv6
 * is keyed by its /48, a whole customer allocation (appsec R1 M3; the other limiters use /56). No resolvable IP fails
 * closed: one shared bucket of 3 for every such creation. Throws 429 `signup_cap_reached`; returning false would make
 * createUser return null and the code route 500.
 */
export async function limitSignUp(context: SignUpContext | null): Promise<void> {
  const ip = ipBucket(context?.headers?.get(CLIENT_IP_HEADER), 48);
  const kind = ip && isGoogleCallback(context) ? "google" : "other";
  const key = ip ? `signup_ip:${kind}:${ip}` : "signup_ip:unknown";
  if ((await hit(key, 86_400_000)).count > SIGN_UP_CAPS[kind]) {
    throw new APIError("TOO_MANY_REQUESTS", { code: "signup_cap_reached", message: "Too many new accounts from this network today. Try again tomorrow." });
  }
}

/** Sign-in methods this deployment can serve. The web shows only these (GET /api/auth-providers). */
export function configuredProviders(e: Env): AuthProvider[] {
  return e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? ["email", "google"] : ["email"];
}

/** The sessions a user may hold at once (api-auth-security-v07): repeated extension reconnects must not grow the table. */
export const SESSIONS_KEPT = 20;

/** Removes all but the user's `keep` most recently used sessions. Returns how many went. */
export async function pruneOldSessions(database: Db, userId: string, keep = SESSIONS_KEPT): Promise<number> {
  const { rowCount } = await database.execute(sql`
    delete from ${schema.session} where user_id = ${userId} and id not in (
      select id from ${schema.session} where user_id = ${userId} order by updated_at desc, id desc limit ${keep})`);
  return rowCount ?? 0;
}

function createAuth() {
  const e = env();
  return betterAuth({
    appName: "Kairos",
    baseURL: e.BETTER_AUTH_URL,
    secret: e.BETTER_AUTH_SECRET,
    basePath: "/api/auth",
    trustedOrigins: [e.WEB_ORIGIN, ...(e.EXTENSION_ORIGIN ? [e.EXTENSION_ORIGIN] : []), ...e.CSRF_ALLOWED_ORIGINS],
    database: drizzleAdapter(db(), {
      provider: "pg",
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification, rateLimit: schema.authRateLimit },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // New accounts sign up by email code or Google (T-009); existing password accounts still sign in and reset by
      // code. AUTH_CREDENTIAL_SIGNUP=1 re-opens password sign-up without a code change (rollback, critic B5).
      disableSignUp: !e.AUTH_CREDENTIAL_SIGNUP,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // A reset by email code signs out every session, including one an attacker already holds.
      revokeSessionsOnPasswordReset: true,
    },
    account: {
      encryptOAuthTokens: true,
      // Explicit, not the library default. Google is trusted to prove the email, but never links into a local
      // account whose email is unverified: that row may be a squatter's pre-registration (pre-hijack).
      accountLinking: { enabled: true, trustedProviders: ["google"], requireLocalEmailVerified: true },
    },
    socialProviders: configuredProviders(e).includes("google")
      ? { google: { clientId: e.GOOGLE_CLIENT_ID!, clientSecret: e.GOOGLE_CLIENT_SECRET! } }
      : {},
    user: {
      // Settings > Delete account. Stripe is cancelled first, then eraseUser (WP-25) archives the ledger, records the
      // erasure and deletes the user row with its cascade; the erasure worker finishes Stripe, R2 and llm_calls. Better
      // Auth's own deletes that follow find nothing left.
      deleteUser: {
        enabled: true,
        // A Stripe outage throws here, which aborts the deletion: billing must never outlive the account.
        beforeDelete: async (deleted) => {
          if (env().STRIPE_SECRET_KEY) {
            const [row] = await db()
              .select({ stripeCustomerId: schema.subscriptions.stripeCustomerId })
              .from(schema.subscriptions)
              .where(eq(schema.subscriptions.userId, deleted.id));
            const cancelled = await cancelBillingForDeletedUser(row?.stripeCustomerId ?? null, {
              list: async (customer) => (await stripe().subscriptions.list({ customer, status: "all", limit: 100 }, INLINE_REQUEST)).data,
              cancel: (id) => stripe().subscriptions.cancel(id, {}, INLINE_REQUEST),
            });
            if (cancelled) logger.info({ userHash: logUserHash(deleted.id), cancelled }, "subscriptions cancelled before account deletion");
          }
          try {
            await eraseUser(db(), deleted.id, "user", tombstoneStore());
          } catch (err) {
            // Stripe is already cancelled; the account still exists and the user can retry. Loud, so it is seen.
            logger.error({ err, userHash: logUserHash(deleted.id) }, "account erasure failed after the Stripe cancel");
            throw err;
          }
          logger.info({ userHash: logUserHash(deleted.id) }, "account erased; the erasure worker finishes the other stores");
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      // auth_rate_limit: shared by every replica and kept across deploys, so one script cannot multiply its budget.
      storage: "database",
      // The per-IP rules of 05-api 6.4 that differ from Better Auth's defaults. /sign-up/email counts attempts while
      // password sign-up is re-opened; the farming cap itself is limitSignUp, at user creation.
      customRules: {
        "/sign-in/email": { window: 60, max: 20 },
        "/sign-in/email-otp": { window: 60, max: 20 },
        "/sign-up/email": { window: 86_400, max: 3 },
        "/email-otp/send-verification-otp": { window: 3_600, max: 10 },
      },
    },
    hooks: { before: createAuthMiddleware(async (ctx) => beforeAuthEndpoint(ctx)) },
    advanced: {
      useSecureCookies: e.NODE_ENV === "production",
      // Written by clientIpResolver: the web edge's x-real-ip, or the hop Railway appended. Never X-Forwarded-For,
      // whose multi-hop form resolved to one 'no-trusted-ip' bucket for the whole site.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 5,
        sendVerificationOnSignUp: true,
        overrideDefaultEmailVerification: true,
        storeOTP: "hashed",
        // Code sign-in creates the account for a new address (T-009); limitSignUp caps that per IP. A send answers the
        // same for known and unknown addresses, so the form never reveals who has an account.
        async sendVerificationOTP({ email, otp, type }) {
          await sendCode(email, OTP_SUBJECTS[type], `Your code is ${otp}. It expires in 10 minutes. If you did not ask for it, ignore this email.`, `otp-${type}`);
        },
      }),
      // The Chrome extension signs in with a one-time token from the web app, then uses a bearer token.
      oneTimeToken({ expiresIn: 5 }),
      bearer(),
    ],
    databaseHooks: {
      // Google's id token is a signed JWT with the email and sub. Better Auth does not encrypt it and nothing reads it
      // after the callback, so it is never stored.
      account: {
        create: { before: async (account) => ({ data: { ...account, idToken: null } }) },
        update: { before: async (account) => ({ data: { ...account, idToken: null } }) },
      },
      session: {
        // After the new session is stored, so the one just created is always among the newest. A failure is logged only:
        // the sign-in must not fail over housekeeping.
        create: {
          after: async (created) => {
            await pruneOldSessions(db(), created.userId).catch((err: unknown) => logger.warn({ err, userHash: logUserHash(created.userId) }, "session pruning failed"));
          },
        },
      },
      user: {
        create: {
          before: async (user, context) => {
            await limitSignUp(context);
            const fields = newUserFields(context);
            return fields ? { data: { ...user, ...fields } } : undefined;
          },
          // Every new user gets a profile, a free plan row and the free credit grant in one transaction. The user row is
          // already committed, so a failure is logged rather than thrown (which would fail the sign-up before its code
          // is mailed); the bootstrap-users reconciler finishes it within 2 minutes and signals signup_repaired.
          after: async (created) => {
            const userHash = logUserHash(created.id);
            await bootstrapUser(db(), created.id).then(
              () => logger.info({ userHash }, "user onboarded"),
              (err: unknown) => logger.error({ err, userHash }, "sign-up bootstrap failed; the reconciler retries it"),
            );
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;
export function auth(): Auth {
  instance ??= createAuth();
  return instance;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

/** The narrow surface the Express app needs, so tests can pass a fake. */
export interface AuthGateway {
  handler: (request: Request) => Promise<Response>;
  /** `fresh`: bypass Better Auth's cookie cache, so a revoked session is refused at once. `createdAt` ages out "session-fresh" routes. */
  getSession: (headers: Headers, opts?: { fresh?: boolean }) => Promise<{ user: SessionUser; sessionId: string; createdAt: Date } | null>;
}

export function authGateway(): AuthGateway {
  const a = auth();
  return {
    handler: (request) => a.handler(request),
    getSession: async (headers, opts) => {
      const result = await a.api.getSession({ headers, query: opts?.fresh ? { disableCookieCache: true } : undefined });
      if (!result) return null;
      return {
        sessionId: result.session.id,
        createdAt: result.session.createdAt,
        user: {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
          emailVerified: result.user.emailVerified,
        },
      };
    },
  };
}
