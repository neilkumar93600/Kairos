import { METHODS } from "node:http";
import express from "express";
import { DEFAULT_PREFERENCES } from "@auto-career/shared";

/**
 * The two-user authorization matrix (CISO mustFix 11, 05-api 5.4, api-auth-security-31, tests-23). One entry per route
 * the app mounts, keyed "METHOD /express/path". test/authz-matrix.test.ts fails when a mounted route has no entry or an
 * entry names no route; test/authz-matrix.int.test.ts runs every signed-in entry as user B against user A's rows.
 */

/** One tenant's seeded rows, as the requests below target them. */
export interface TenantIds {
  applicationId: string;
  factId: string;
  answerId: string;
  matchId: string;
  jobId: string;
  fileKey: string;
  /** WP-17: the default base resume, one of its revisions and an import. */
  resumeId: string;
  revisionId: string;
  importId: string;
  /** The wizard's typed job (WP onboarding-wizard). */
  employmentId: string;
  /** WP-35: a saved search. */
  savedSearchId: string;
  /** WP-21: a tracker item, a contact and an interview of that item. */
  trackerItemId: string;
  contactId: string;
  interviewId: string;
}

/** Exempt from the two-user check, with the reason: no session user, or a credential of its own. */
export interface PublicEntry {
  public: string;
}

/**
 * A signed-in route. `request` builds what the caller sends for a tenant's ids; a route whose request uses no id acts
 * on the caller's own rows only. `foreign` is the status for another user's ids when it is not 404, with `why`.
 */
export interface TenantEntry {
  request: (ids: TenantIds) => { path: string; body?: object };
  foreign?: number;
  why?: string;
  /** Read uncached with no age limit (05-api session-nocache), like the extension's claim. */
  nocache?: true;
  /** A session-fresh route (05-api 5.2): test/fresh-matrix.test.ts holds this flag against how routes/index.ts mounts it. */
  fresh?: true;
}

export type MatrixEntry = PublicEntry | TenantEntry;

/** Planted in internal columns and in the pasted resume text; no response may ever carry it. */
export const MARKER = "zqinternal7marker";

const own = (path: string, body?: object): TenantEntry => ({ request: () => ({ path, body }) });

export const MATRIX: Record<string, MatrixEntry> = {
  "GET /health": { public: "status only, never user data (Railway's healthcheck)" },
  "GET /api/health": { public: "the same status-only health check through the Vercel rewrite" },
  "ALL /api/auth/*splat": { public: "Better Auth: sign-in and the caller's own session; it checks its own origins and limits" },
  "POST /api/webhooks/stripe": { public: "Stripe: the signature is the credential, and the event names its own customer" },
  "POST /api/webhooks/inbound-email": { public: "Postmark inbound: the token is the credential; mail is filed by forwarding address" },
  "POST /api/webhooks/postmark/inbound/:pathSecret": {
    public: "Postmark inbound (WP-24): the path secret and Basic pair are the credential; mail is filed by forwarding address",
  },
  "POST /api/webhooks/postmark-events": { public: "Postmark delivery events: the token is the credential; it only adds or lifts address-hash suppressions" },
  "POST /api/contact": { public: "the public contact form: stores a message and reads nothing back" },
  "GET /api/applications/:id/resend-link": { public: "the signed token is the credential; GET only reads, and shows what a POST would do" },
  "POST /api/applications/:id/resend-link": { public: "the signed token is the credential; single use, it re-approves one failed application of the token's own user" },
  "GET /api/billing/offer-pause/undo": { public: "the signed token is the credential; GET only reads, and shows what a POST would cancel" },
  "POST /api/billing/offer-pause/undo": { public: "the signed token is the credential; single use, it cancels one pending offer pause of the token's own user" },
  "GET /api/unsubscribe": { public: "the signed token is the credential; GET only reads, and shows what a POST would stop" },
  "POST /api/unsubscribe": { public: "the signed token is the credential; it turns off one optional mail kind for the token's own user" },
  "POST /api/newsletter": { public: "the public newsletter form: the same 202 for every address, reads nothing back" },
  "POST /api/newsletter/confirm": { public: "the emailed confirm token is the credential; it confirms one address and returns nothing" },
  "GET /api/newsletter/unsubscribe": { public: "changes and reads nothing: redirects to the web page that posts the token" },
  "POST /api/newsletter/unsubscribe": { public: "RFC 8058 one-click: the token in the URL is the credential, no cookie is read" },
  "GET /api/auth-providers": { public: "the configured sign-in methods; no user data" },

  "GET /api/me": own("/api/me"),
  "GET /api/profile": own("/api/profile"),
  "PUT /api/profile/contact": own("/api/profile/contact", {
    phone: "555-0100", city: "Austin", country: null, linkedinUrl: null, githubUrl: null, portfolioUrl: null,
  }),
  "GET /api/profile/application-details": own("/api/profile/application-details"),
  "PUT /api/profile/application-details": own("/api/profile/application-details", { noticePeriod: "1_month", openToRelocation: true, expectedSalary: null }),
  "PUT /api/profile/onboarding": own("/api/profile/onboarding", { goals: ["find"], targetRoles: ["Software Engineer"] }),
  "PUT /api/profile/preferences": own("/api/profile/preferences", {
    ...DEFAULT_PREFERENCES, roles: ["Software Engineer"], workAuthorization: "citizen_or_pr",
  }),
  "POST /api/profile/resumes": own("/api/profile/resumes", { name: "Imported resume", text: `${"Built and ran billing services. ".repeat(8)}${MARKER}` }),
  "GET /api/profile/facts": own("/api/profile/facts"),
  "POST /api/profile/facts": own("/api/profile/facts", { kind: "skill", text: "Wrote the authorization matrix", confirmed: false }),
  "PATCH /api/profile/facts/:id": { request: (t) => ({ path: `/api/profile/facts/${t.factId}`, body: { confirmed: true } }) },
  "DELETE /api/profile/facts/:id": {
    request: (t) => ({ path: `/api/profile/facts/${t.factId}` }),
    foreign: 204,
    why: "an idempotent delete: a missing or foreign id is 204 and deletes nothing (frozen, 05-api 12.2)",
  },
  "GET /api/profile/answers": own("/api/profile/answers"),
  "PATCH /api/profile/answers/:id": { request: (t) => ({ path: `/api/profile/answers/${t.answerId}`, body: { answer: "Mine", approved: true } }) },

  "GET /api/matches": own("/api/matches"),
  "GET /api/matches/summary": own("/api/matches/summary"),
  "POST /api/matches/:id/skip": { request: (t) => ({ path: `/api/matches/${t.matchId}/skip` }) },
  "POST /api/matches/:id/queue": { request: (t) => ({ path: `/api/matches/${t.matchId}/queue` }) },

  // An unsupported link is refused before any fetch, so the import never leaves the process.
  "POST /api/jobs/import": own("/api/jobs/import", { url: "https://example.com/jobs/1" }),
  "GET /api/jobs/:jobId/fit": { request: (t) => ({ path: `/api/jobs/${t.jobId}/fit` }) },
  "POST /api/jobs/:jobId/tailor": { request: (t) => ({ path: `/api/jobs/${t.jobId}/tailor` }) },

  "GET /api/resume": own("/api/resume"),
  "PUT /api/resume": own("/api/resume", {
    name: "Base resume", density: "comfortable", contact: { name: "Test User", email: "user@test.local", phone: "", location: "", links: [] }, sections: [],
  }),
  "POST /api/resume/suggestions": { request: (t) => ({ path: "/api/resume/suggestions", body: { scope: "resume", jobId: t.jobId } }) },

  "GET /api/applications": own("/api/applications"),
  "GET /api/applications/:id": { request: (t) => ({ path: `/api/applications/${t.applicationId}` }) },
  "PATCH /api/applications/:id": { request: (t) => ({ path: `/api/applications/${t.applicationId}`, body: { coverLetter: null } }) },
  "POST /api/applications/approve": {
    fresh: true,
    request: (t) => ({ path: "/api/applications/approve", body: { applicationIds: [t.applicationId], channel: "extension" } }),
    foreign: 200,
    why: "approves the caller's own drafts among the ids sent; another user's id is left out ({ approved: [] })",
  },
  "POST /api/applications/:id/drafts": { request: (t) => ({ path: `/api/applications/${t.applicationId}/drafts`, body: { kind: "cover_letter" } }) },
  "POST /api/applications/:id/stage/clear": { request: (t) => ({ path: `/api/applications/${t.applicationId}/stage/clear` }) },
  "POST /api/applications/:id/withdraw": { request: (t) => ({ path: `/api/applications/${t.applicationId}/withdraw` }) },
  "POST /api/applications/:id/resend": { fresh: true, request: (t) => ({ path: `/api/applications/${t.applicationId}/resend`, body: { channel: "extension", acknowledgeUnconfirmed: true } }) },

  "GET /api/credits": own("/api/credits"),
  "GET /api/inbox": own("/api/inbox"),
  "GET /api/forwarding/status": own("/api/forwarding/status"),
  "POST /api/forwarding/confirm": own("/api/forwarding/confirm", { provider: "other" }),
  "POST /api/billing/checkout": { ...own("/api/billing/checkout", { plan: "starter", interval: "month" }), fresh: true },
  "POST /api/billing/portal": { ...own("/api/billing/portal"), fresh: true },
  // WP-33: the caller's own pause only; neither takes an id.
  "GET /api/billing/offer-pause": own("/api/billing/offer-pause"),
  "POST /api/billing/offer-pause/resume": own("/api/billing/offer-pause/resume"),

  "GET /api/extension/queue": own("/api/extension/queue"),
  "POST /api/extension/claim": { nocache: true, request: (t) => ({ path: "/api/extension/claim", body: { applicationId: t.applicationId } }) },
  "POST /api/extension/release": { request: (t) => ({ path: "/api/extension/release", body: { applicationId: t.applicationId } }) },
  "POST /api/extension/report": {
    request: (t) => ({
      path: "/api/extension/report",
      body: { applicationId: t.applicationId, outcome: "failed", filledFields: [], submittedAt: "2026-11-03T00:00:00.000Z" },
    }),
  },

  "GET /api/files/*key": { request: (t) => ({ path: `/api/files/${t.fileKey}` }) },

  // WP-17: imports, bulk confirm and the resume library.
  "POST /api/profile/imports": own("/api/profile/imports", { text: `${"Built and ran billing services in TypeScript. ".repeat(6)}` }),
  "GET /api/profile/imports/:id": { request: (t) => ({ path: `/api/profile/imports/${t.importId}` }) },
  "POST /api/profile/facts/confirm": { request: (t) => ({ path: "/api/profile/facts/confirm", body: { ids: [t.factId] } }) },
  "GET /api/profile/employments": own("/api/profile/employments"),
  "POST /api/profile/employments": own("/api/profile/employments", { title: "Engineer", company: "Acme", location: null, startMonth: "2021-03", endMonth: null, isCurrent: true, results: ["Cut billing latency by 40%."] }),
  "PATCH /api/profile/employments/:id": { request: (t) => ({ path: `/api/profile/employments/${t.employmentId}`, body: { title: "Staff Engineer" } }) },
  "DELETE /api/profile/employments/:id": { request: (t) => ({ path: `/api/profile/employments/${t.employmentId}` }) },
  "GET /api/resumes": own("/api/resumes"),
  "POST /api/resumes": { request: (t) => ({ path: "/api/resumes", body: { from: "duplicate", sourceId: t.resumeId, name: "Copy" } }) },
  "POST /api/resumes/suggestions": { request: (t) => ({ path: "/api/resumes/suggestions", body: { scope: "resume", resumeId: t.resumeId } }) },
  "POST /api/resumes/tailor": { request: (t) => ({ path: "/api/resumes/tailor", body: { jobId: t.jobId } }) },
  "GET /api/resumes/:id": { request: (t) => ({ path: `/api/resumes/${t.resumeId}` }) },
  "GET /api/resumes/:id/export": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/export?format=txt` }) },
  "PUT /api/resumes/:id": { request: (t) => ({ path: `/api/resumes/${t.resumeId}`, body: { name: "Base resume", density: "comfortable", contact: { name: "Test User", email: "user@test.local", phone: "", location: "", links: [] }, sections: [] } }) },
  "PATCH /api/resumes/:id": { request: (t) => ({ path: `/api/resumes/${t.resumeId}`, body: { name: "Renamed" } }) },
  "DELETE /api/resumes/:id": { request: (t) => ({ path: `/api/resumes/${t.resumeId}` }) },
  "GET /api/resumes/:id/new-facts": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/new-facts` }) },
  "POST /api/resumes/:id/new-facts": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/new-facts` }) },
  "POST /api/resumes/:id/default": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/default` }) },
  "GET /api/resumes/:id/revisions": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/revisions` }) },
  "POST /api/resumes/:id/revisions": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/revisions`, body: { name: "Before review" } }) },
  "GET /api/resumes/:id/revisions/:revId": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/revisions/${t.revisionId}` }) },
  "POST /api/resumes/:id/revisions/:revId/restore": { request: (t) => ({ path: `/api/resumes/${t.resumeId}/revisions/${t.revisionId}/restore` }) },
  // WP-27: ADMIN_USER_IDS is empty in the matrix run, so every signed-in caller is a non-admin and gets the 404 of a route
  // that does not exist. The admin behaviour itself (a 15-minute session, audit rows) is test/ops.int.test.ts, and test/fresh-matrix.test.ts holds the `fresh` flags.
  "GET /api/admin/flags": { ...own("/api/admin/flags"), fresh: true },
  "PUT /api/admin/flags/:key": { ...own("/api/admin/flags/approvals_frozen", { value: true }), fresh: true },
  "GET /api/admin/info": { ...own("/api/admin/info"), fresh: true },
  "GET /api/admin/companies": { ...own("/api/admin/companies"), fresh: true },
  "POST /api/admin/companies/:id/activate": { ...own("/api/admin/companies/00000000-0000-4000-8000-000000000001/activate"), fresh: true },
  "GET /api/admin/board-requests": { ...own("/api/admin/board-requests"), fresh: true },
  "GET /api/admin/outbox": { ...own("/api/admin/outbox"), fresh: true },
  "POST /api/admin/outbox/:id/resume": { ...own("/api/admin/outbox/00000000-0000-4000-8000-000000000001/resume", { reason: "matrix" }), fresh: true },
  "POST /api/admin/companies/:id/deactivate": { ...own("/api/admin/companies/00000000-0000-4000-8000-000000000001/deactivate"), fresh: true },
  // WP-44: every statement filters by the caller's user id; read-all touches only the caller's unread rows.
  "GET /api/notifications": own("/api/notifications"),
  "POST /api/notifications/read": own("/api/notifications/read", { all: true }),
  // WP-35: email preferences act on the caller's own profile; a saved search is reached by id and by owner.
  "GET /api/email-preferences": own("/api/email-preferences"),
  "PATCH /api/email-preferences": own("/api/email-preferences", { digest: true }),
  // WP-21. POST /api/tracker takes a match id, so another user's is a 404 like the rest; its { url } form sits behind writerLimiter and is not walked here.
  "GET /api/tracker": own("/api/tracker"),
  "POST /api/tracker": { request: (t) => ({ path: "/api/tracker", body: { matchId: t.matchId } }) },
  "GET /api/tracker/insights": own("/api/tracker/insights"),
  "GET /api/tracker/:id": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}` }) },
  "PATCH /api/tracker/:id": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}`, body: { notes: "Theirs" } }) },
  "GET /api/tracker/:id/events": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}/events` }) },
  "POST /api/tracker/:id/interviews": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}/interviews`, body: { startsAt: "2030-01-01T10:00:00.000Z", timeZone: "UTC", durationMinutes: 30, kind: "video" } }) },
  "PATCH /api/tracker/:id/interviews/:iid": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}/interviews/${t.interviewId}`, body: { outcome: "Theirs" } }) },
  "DELETE /api/tracker/:id/interviews/:iid": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}/interviews/${t.interviewId}` }) },
  "GET /api/tracker/:id/interviews/:iid.ics": { request: (t) => ({ path: `/api/tracker/${t.trackerItemId}/interviews/${t.interviewId}.ics` }) },
  "GET /api/contacts": own("/api/contacts"),
  "POST /api/contacts": { request: (t) => ({ path: "/api/contacts", body: { name: "Theirs", jobIds: [t.trackerItemId] } }) },
  "GET /api/contacts/:id": { request: (t) => ({ path: `/api/contacts/${t.contactId}` }) },
  "PATCH /api/contacts/:id": { request: (t) => ({ path: `/api/contacts/${t.contactId}`, body: { notes: "Theirs" } }) },
  "DELETE /api/contacts/:id": { request: (t) => ({ path: `/api/contacts/${t.contactId}` }) },
  "GET /api/interviews": own("/api/interviews"),
  "GET /api/applications/:id/events": { request: (t) => ({ path: `/api/applications/${t.applicationId}/events` }) },
  "GET /api/saved-searches": own("/api/saved-searches"),
  "POST /api/saved-searches": own("/api/saved-searches", { name: "Remote only", filters: { remoteOnly: true }, frequency: "weekly" }),
  "PATCH /api/saved-searches/:id": { request: (t) => ({ path: `/api/saved-searches/${t.savedSearchId}`, body: { frequency: "off" } }) },
  "DELETE /api/saved-searches/:id": {
    request: (t) => ({ path: `/api/saved-searches/${t.savedSearchId}` }),
    foreign: 204,
    why: "an idempotent delete: a missing or foreign id is 204 and deletes nothing (05-api 10.8)",
  },
};

type Layer = { route?: { path: string | string[]; methods: Record<string, boolean> }; handle: { stack?: Layer[] }; mountPath?: string | string[] };
type Stacked = { stack: Layer[] };

/**
 * From now on, tags every layer Router#use adds with the path it was mounted at: Express 5 keeps only a matcher closure,
 * so a nested router's prefix cannot be read back otherwise. Call it before importing the app.
 * ponytail: patches Router.prototype.use in the test worker; the route registry (05-api 2.2) makes it unnecessary.
 */
export function recordMountPaths(): void {
  const proto = express.Router.prototype as { use: (this: Stacked, ...args: unknown[]) => unknown };
  const use = proto.use;
  if (use.name === "recordingUse") return;
  proto.use = function recordingUse(this: Stacked, ...args: unknown[]) {
    const before = this.stack.length;
    const result = use.apply(this, args);
    // Router#use's own rule: the first argument is the path unless it (or its first nested element) is a function.
    let first = args[0];
    while (Array.isArray(first) && first.length > 0) first = first[0];
    const path = (typeof first === "function" ? "/" : args[0]) as string | string[];
    for (const layer of this.stack.slice(before)) layer.mountPath = path;
    return result;
  };
}

/** "METHOD /path" for every route `app` serves, nested routers included; "ALL" for app.all. Sorted, unique. */
export function listRoutes(app: unknown): string[] {
  const out = new Set<string>();
  const walk = (stack: Layer[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        const { methods } = layer.route;
        // app.all registers every method one by one; Route#all sets _all.
        const all = methods._all || METHODS.every((m) => methods[m.toLowerCase()]);
        for (const path of [layer.route.path].flat()) {
          const full = path === "/" && prefix ? prefix : prefix + path;
          for (const method of all ? ["ALL"] : Object.keys(methods).map((m) => m.toUpperCase())) out.add(`${method} ${full}`);
        }
      } else if (layer.handle.stack) {
        if (layer.mountPath === undefined) throw new Error("A router was mounted before recordMountPaths() ran; import the app after calling it");
        for (const mount of [layer.mountPath].flat()) walk(layer.handle.stack, mount === "/" ? prefix : prefix + mount);
      }
    }
  };
  walk((app as { router: Stacked }).router.stack, "");
  return [...out].sort();
}

/** Mounted routes without a matrix entry, and entries that name no mounted route. Both must be empty. */
export function uncovered(routes: string[], matrix: Record<string, unknown> = MATRIX) {
  return { missing: routes.filter((r) => !(r in matrix)), stale: Object.keys(matrix).filter((k) => !routes.includes(k)) };
}
