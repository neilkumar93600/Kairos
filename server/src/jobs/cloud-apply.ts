import { DelayedError, type Job } from "bullmq";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import type { Browser, BrowserContext, Frame, Page } from "playwright-core";
import { submissionReportSchema, type ApplicationAnswer, type ResumeLine, type SubmissionReport } from "@auto-career/shared";
// The filler's own selector (07-cloud-applier 3.2). server/Dockerfile copies these files for its build too, since build.mjs bundles every entry.
import { detectAdapter } from "../../../extension/src/ats";
import { db } from "../db/client";
import { applierEnv } from "../lib/env";
import { boardBlocked, getFlags } from "../lib/flags";
import { logger } from "../lib/logger";
import { count, slo } from "../lib/metrics";
import { signal } from "../lib/sentry";
import { boundedEvidence, cloudAllowed, type FailureCode } from "../services/submissions";
import { admitOrPark, type ApplyGate } from "./apply-gate";
import { applierPool } from "./browser-pool";
import { egressGuardUrl, isInternalTarget } from "./egress-guard";
import { renderAndWait, type JobData } from "./queues";

/**
 * The cloud applier runs the same form filler the Chrome extension uses (built to extension/dist/filler.js),
 * injected into a headless Chromium page. One code path fills forms in both places. Every employer page is hostile
 * (06-infrastructure T12): the applier opens only the five ATS hosts, aborts top-level navigation anywhere else and
 * any request to an internal address, trusts nothing the page returns beyond the report's shape, and stores coded
 * reasons only (WP-04, CISO mustFix 1).
 */

/** The only hosts the applier navigates to (APPLIER_ALLOWED_HOSTS, 07-cloud-applier 3.2), and the ATS each belongs to. */
export const APPLY_HOSTS = new Map([
  ["job-boards.greenhouse.io", "greenhouse"],
  ["boards.greenhouse.io", "greenhouse"],
  ["jobs.lever.co", "lever"],
  ["jobs.eu.lever.co", "lever"],
  ["jobs.ashbyhq.com", "ashby"],
]);

/** The filler clicks submit and waits up to 20 s for the confirmation; this bounds the whole call. */
const FILL_DEADLINE_MS = 120_000;

/** https, no credentials or port, host on the allowlist. Checked before goto and on every top-level navigation. */
export function isAllowedApplyUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === "https:" && !u.username && !u.password && !u.port && APPLY_HOSTS.has(u.hostname);
}

/** The ATS whose limits a run counts against (jobs/apply-gate.ts); undefined for a URL the applier refuses anyway. */
export function atsOfApplyUrl(raw: string): string | undefined {
  try {
    return APPLY_HOSTS.get(new URL(raw).hostname);
  } catch {
    return undefined;
  }
}

// The route check below and the egress guard share one rule; the guard also refuses names that resolve to private addresses.
export { isInternalTarget };

export type ChallengeKind = "recaptcha" | "hcaptcha" | "turnstile" | "interstitial" | "http_403" | "http_429";

/**
 * The bot check a frame URL belongs to, or null (07-cloud-applier 3.5). Invisible reCAPTCHA and hCaptcha load on
 * many forms and ask nothing, so their invisible frames are not challenges; visibility is checked on the element.
 */
export function challengeKind(frameUrl: string): ChallengeKind | null {
  let u: URL;
  try {
    u = new URL(frameUrl);
  } catch {
    return null;
  }
  if (/^(www\.)?(google\.com|recaptcha\.net)$/.test(u.hostname) && u.pathname.startsWith("/recaptcha/")) {
    if (u.pathname.endsWith("/bframe")) return "recaptcha";
    return u.pathname.endsWith("/anchor") && u.searchParams.get("size") !== "invisible" ? "recaptcha" : null;
  }
  if (u.hostname === "hcaptcha.com" || u.hostname.endsWith(".hcaptcha.com")) return u.hash.includes("frame=checkbox-invisible") ? null : "hcaptcha";
  return u.hostname === "challenges.cloudflare.com" ? "turnstile" : null;
}

/**
 * The filler's failure reasons (extension/src/filler.ts, pinned by a test) as codes. Only the first three happen
 * before the click; anything else, including a reason the page made up, may follow a click and is unconfirmed.
 */
export function codeForFillerReason(reason = ""): FailureCode {
  if (reason.startsWith("Required fields left empty")) return "required_missing";
  if (/^(Unsupported application page|Submit button not found|Filled for review)/.test(reason)) return "applier_error";
  return "unconfirmed";
}

export type CloudOutcome = { submitted: true; report: SubmissionReport } | { submitted: false; code: FailureCode; detail: string };

const fail = (code: FailureCode, detail: string): CloudOutcome => ({ submitted: false, code, detail });

export interface ResumePdf {
  name: string;
  buffer: Buffer;
}

export interface FillInput {
  applicationId: string;
  applyUrl: string;
  answers: ApplicationAnswer[];
  resumeLines: ResumeLine[];
  coverLetter: string | null;
  fillerSource: string;
  /** The snapshot PDF; null when this send has none (a legacy row) or the render failed. */
  resumePdf?: ResumePdf | null;
  /** Why the render failed, coded; only with no PDF. Decides what a resume input on the page does with the run. */
  renderFailure?: string | null;
  /** Writes the phase, and commits before the page can see the click: a run that cannot record `filling` never fills. Rejects when the attempt is closed. */
  onPhase?: (phase: "navigating" | "filling") => Promise<void>;
}

/** A visible challenge on the page, or null. Never clicks or types into one (INV-8). */
async function visibleChallenge(page: Page): Promise<ChallengeKind | null> {
  for (const frame of page.frames()) {
    const kind = challengeKind(frame.url());
    if (!kind) continue;
    const el = await frame.frameElement().catch(() => null);
    const shown = await el
      ?.evaluate((e: Element) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      })
      .catch(() => false);
    if (shown) return kind;
  }
  const title = await page.title().catch(() => "");
  const marker = await page.$("#challenge-form, #challenge-running, #challenge-stage").catch(() => null);
  return /^(just a moment|checking your browser|attention required)/i.test(title) || marker ? "interstitial" : null;
}

/** What the applier reads of the page in the main frame: its text, whether it finished loading, whether it still shows a form. */
const readPage = () => ({
  text: document.body?.innerText || document.body?.textContent || "",
  ready: document.readyState === "complete",
  form: !!document.querySelector("form [required], button[type=submit], input[type=submit], form button:not([type]), form input[type=button], form input:not([type=hidden])"),
});
type PageRead = { text: string; ready: boolean; form?: boolean };
const asDoc = (text: string) => ({ body: { innerText: text } }) as unknown as Document;
const withoutHash = (u: string) => u.split("#")[0];

/**
 * The only confirmation (CEO decision 2026-11-27, R3c): the board's own confirmation address (Lever /thanks, Greenhouse
 * /confirmation), on an allowed host, reached by the submit, so not the apply address itself. Page text never confirms: a job
 * description or the error after a refused POST can say "application received" (R3c B1, B3, B4). A board that confirms in
 * place (Ashby) ends unconfirmed: needs_check, never a charge.
 */
function atConfirmationAddress(url: string, applyUrl: string): boolean {
  if (withoutHash(url) === withoutHash(applyUrl) || !isAllowedApplyUrl(url)) return false;
  return !!detectAdapter(new URL(url))?.isConfirmation(asDoc(""), new URL(url)); // empty text: the URL rule alone
}

/**
 * The filler waits for the confirmation inside the page, and that wait dies with the page when the submit navigates (a
 * plain form POST; Lever's redirect to /thanks). Then the landed page is read, for as long as the filler would have waited,
 * and counts as confirmed only when all of these hold: it is a confirmation address (atConfirmationAddress); the main-frame
 * document the browser landed on answered 2xx (a 422 is never a send); and it shows no form any more. Anything else stays
 * unconfirmed (needs_check, never charged). The page's report is gone with it, so the fields are not listed; the receipt is
 * built from the stored answers anyway (services/settle.ts).
 */
async function confirmedAfterNavigation(
  page: Page,
  input: FillInput,
  attached: boolean,
  seen: { isBlocked: () => boolean; landedDoc: () => { url: string; status: number } | undefined },
): Promise<SubmissionReport | null> {
  // A page that has loaded and sat on one URL for 3 s without a confirmation is not one; a client redirect moves the URL on.
  let lastUrl = "";
  let still = Date.now();
  for (const until = Date.now() + 20_000; Date.now() < until && !seen.isBlocked(); await new Promise((r) => setTimeout(r, 250))) {
    const url = page.url();
    if (url !== lastUrl) [lastUrl, still] = [url, Date.now()];
    if (!isAllowedApplyUrl(url)) continue;
    const landed: PageRead | null = await page.evaluate(readPage).catch(() => null);
    if (!landed) continue; // mid-navigation
    const doc = seen.landedDoc();
    const answered = !!doc && withoutHash(doc.url) === withoutHash(url) && doc.status >= 200 && doc.status < 300;
    if (!answered || landed.form || !atConfirmationAddress(url, input.applyUrl)) {
      if (landed.ready && Date.now() - still > 3_000) return null;
      continue;
    }
    return {
      applicationId: input.applicationId,
      outcome: "submitted",
      filledFields: attached ? [{ fieldKey: "resume", label: "Resume", value: input.resumePdf!.name }] : [],
      confirmationText: landed.text.slice(0, 1000),
      submittedAt: new Date().toISOString(),
    };
  }
  return null;
}

/**
 * Holds the main frame's navigations to the allowlist on every redirect hop, before the request leaves. context.route
 * never sees a hop: Playwright continues redirects itself (T-006.5; it reached a real jobs.lever.co in T-006.2). This
 * session pauses only main-frame documents; the egress guard covers every other connection.
 */
async function guardTopLevelHops(context: BrowserContext, page: Page, onBlocked: (url: string) => void): Promise<void> {
  const cdp = await context.newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  cdp.on("Fetch.requestPaused", (e: { requestId: string; frameId: string; request: { url: string } }) => {
    const block = e.frameId === frameTree.frame.id && !isAllowedApplyUrl(e.request.url);
    if (block) onBlocked(e.request.url);
    // A page controls when this runs: nothing here may reject unhandled.
    void (block ? cdp.send("Fetch.failRequest", { requestId: e.requestId, errorReason: "BlockedByClient" }) : cdp.send("Fetch.continueRequest", { requestId: e.requestId })).catch(() => {});
  });
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }] });
}

/**
 * Opens the apply page in a fresh context and runs the filler once with submit: true. Once the context exists every
 * path ends in an outcome (processCloudApply catches the rest). Before the filler call nothing can have reached the employer (applier_error and friends, resendable);
 * after it starts, an error or timeout may follow the click and is unconfirmed (needs_check, never resent blind).
 */
export async function fillInBrowser(browser: Pick<Browser, "newContext">, input: FillInput, fillDeadlineMs = FILL_DEADLINE_MS): Promise<CloudOutcome> {
  if (!isAllowedApplyUrl(input.applyUrl)) return fail("applier_error", "apply_url_rejected");

  // No bypassCSP: the filler is evaluated through the DevTools protocol, which the page's CSP does not govern
  // (checked on Greenhouse, Lever and Ashby, 2026-11-03), so the page keeps its own CSP. Every connection goes through
  // the egress guard; Playwright's proxy option keeps loopback on the proxy too (no implicit bypass).
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, proxy: { server: await egressGuardUrl() } });
  let page: Page | undefined;
  let navBlocked = false;
  let filling = false;
  let attached = false;
  // Read for confirmedAfterNavigation: what the main frame landed on after the click.
  let landedDoc: { url: string; status: number } | undefined;
  try {
    await input.onPhase?.("navigating");
    // Nothing here may throw or reject: a page controls when it runs, and an unhandled rejection would end the process.
    await context.route("**/*", (route) => {
      const req = route.request();
      let frame: Frame | undefined;
      try {
        frame = req.frame();
      } catch {} // a popup's first navigation is issued before its frame exists
      const topLevel = req.isNavigationRequest() && (!frame || frame.parentFrame() === null);
      const internal = isInternalTarget(req.url());
      if (internal || (topLevel && !isAllowedApplyUrl(req.url()))) {
        navBlocked ||= topLevel && !!frame && frame === page?.mainFrame(); // a popup's navigation is blocked, not fatal
        logger.warn({ applicationId: input.applicationId, host: req.url().split("/")[2], topLevel }, "applier request blocked");
        // A count only: the host stays in the log (CISO mustFix 10).
        signal(internal ? "applier_internal_blocked" : "applier_nav_blocked");
        return route.abort("blockedbyclient").catch(() => {});
      }
      return route.fallback().catch(() => {});
    });
    page = await context.newPage();
    const mainPage = page;
    await guardTopLevelHops(context, mainPage, (url) => {
      navBlocked = true;
      logger.warn({ applicationId: input.applicationId, host: url.split("/")[2], topLevel: true }, "applier redirect hop blocked");
      signal("applier_nav_blocked");
    });
    mainPage.on("response", (r) => {
      try {
        if (filling && r.request().isNavigationRequest() && r.frame() === mainPage.mainFrame()) landedDoc = { url: r.url(), status: r.status() };
      } catch {} // a response with no frame is not the main frame's
    });
    context.on("page", (p) => void (p !== page && p.close())); // popups: the run uses one page
    page.on("dialog", (d) => void d.dismiss().catch(() => {}));

    const response = await page.goto(input.applyUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => {});
    // A redirect is not routed again, so the landing URL is checked too.
    if (navBlocked || !isAllowedApplyUrl(page.url())) return fail("applier_error", "nav_host_not_allowed");
    const status = response?.status() ?? 0;
    if (status === 404 || status === 410) return fail("posting_closed", "closed_on_apply_page");
    if (status === 403 || status === 429) return fail("challenge", `http_${status}`);
    const before = await visibleChallenge(page);
    if (before) return fail("challenge", before);

    await page.evaluate(input.fillerSource);
    // Before the mark of `filling` (phase `navigating`): an attach that fails, or a file the page wants and we lack, still
    // means nothing was sent. A page with no resume input sends without a file whatever the render did, as before WP-19.
    const selector = detectAdapter(new URL(input.applyUrl))?.resumeInputSelector;
    const fileInput = selector ? await page.$(selector) : null;
    if (fileInput && input.resumePdf) {
      const ok = await fileInput
        .setInputFiles({ name: input.resumePdf.name, mimeType: "application/pdf", buffer: input.resumePdf.buffer }, { timeout: 15_000 })
        .then(() => true, () => false);
      if (!ok) return fail("applier_error", "attach_failed");
      attached = true;
    } else if (fileInput && input.renderFailure) {
      // The document had a resume and we could not make the file: never send it without one, required or not.
      return fail("render_failed", input.renderFailure);
    } else if (fileInput && (await fileInput.evaluate((e) => (e as HTMLInputElement).required))) {
      return fail("applier_error", "resume_missing");
    }
    await input.onPhase?.("filling");
    filling = true;
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("fill deadline")), fillDeadlineMs);
    });
    const payload = { applicationId: input.applicationId, answers: input.answers, resumeLines: input.resumeLines, coverLetter: input.coverLetter, submit: true };
    const raw: unknown = await Promise.race([
      page.evaluate((p) => (window as unknown as { __kairosFill: (p: unknown) => Promise<unknown> }).__kairosFill(p), payload),
      deadline,
    ]).finally(() => clearTimeout(timer));

    // The page wrote this object: keep its shape only, and pin it to the application the applier claimed.
    const parsed = submissionReportSchema.safeParse({ ...(raw as object), applicationId: input.applicationId, submittedAt: new Date().toISOString() });
    if (!parsed.success) return fail("unconfirmed", "invalid_report");
    if (attached) parsed.data.filledFields.push({ fieldKey: "resume", label: "Resume", value: input.resumePdf!.name });
    if (parsed.data.outcome === "submitted") {
      // Whatever filler wrote this (an older one confirmed on page text), only a confirmation address counts: here, or where
      // a navigation the click started lands.
      if (!navBlocked && atConfirmationAddress(page.url(), input.applyUrl)) return { submitted: true, report: parsed.data };
      const landed = await confirmedAfterNavigation(page, input, attached, { isBlocked: () => navBlocked, landedDoc: () => landedDoc });
      return landed ? { submitted: true, report: landed } : fail("unconfirmed", "no_confirmation_address");
    }
    // A captcha that appears on submit blocks the post, so it is a challenge rather than an unconfirmed send.
    const after = await visibleChallenge(page);
    return after ? fail("challenge", after) : fail(codeForFillerReason(parsed.data.failureReason), "filler_reported");
  } catch (err) {
    // Typical after the click: the confirmation navigates, which destroys the page context and rejects evaluate.
    logger.warn({ err, applicationId: input.applicationId, filling }, "cloud apply run interrupted");
    if (filling) {
      // A deadline means the page hung, not that it moved on: there is no landed page to read.
      const report = page && (err as Error).message !== "fill deadline" ? await confirmedAfterNavigation(page, input, attached, { isBlocked: () => navBlocked, landedDoc: () => landedDoc }).catch(() => null) : null;
      return report ? { submitted: true, report } : fail("unconfirmed", "fill_interrupted");
    }
    return fail("applier_error", navBlocked ? "nav_host_not_allowed" : "navigation_failed");
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * How long the run waits for its file. Three tries fit when each is quick (a render is about a second); a slow path (a 10 s
 * kill, then a 30 s R2 put, three times, plus 2 s and 4 s of backoff) is about 130 s and does not fit, so the wait ends
 * first as render_wait_timeout and the run goes on without the file. The heartbeat runs throughout.
 */
const RENDER_WAIT_MS = 90_000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;

/** Reads the presigned link from Node, not from the page, so the employer's page never sees it. Bounded in size and time, and no redirect. */
export async function fetchPdf(url: string, fetcher: typeof fetch = fetch): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("pdf_url_rejected");
  }
  if (parsed.protocol !== "https:") throw new Error("pdf_url_rejected");
  const res = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !res.body) throw new Error("pdf_fetch_failed");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_PDF_BYTES) throw new Error("pdf_too_large");
    chunks.push(chunk);
  }
  const pdf = Buffer.concat(chunks);
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("pdf_not_pdf");
  return pdf;
}

/**
 * The send's PDF, rendered on the worker at claim time (PRD 7.6). The applier holds no storage token and no Typst: it asks for
 * its own attempt, as the holder of the mark, and the worker answers with a 60-second presigned link through the job's result,
 * which renderAndWait removes from Redis on reading. Rejects when it cannot be had.
 */
export async function snapshotPdf(applicationId: string, attemptNo: number, attemptId: string, worker: string): Promise<ResumePdf | null> {
  const rendered = await renderAndWait({ kind: "snapshot", applicationId, attemptNo, attemptId, worker }, RENDER_WAIT_MS);
  return rendered.url ? { name: rendered.filename, buffer: await fetchPdf(rendered.url) } : null;
}

let filler: string | undefined;
const fillerSource = () => (filler ??= readFileSync(applierEnv().FILLER_SCRIPT_PATH, "utf8"));

/** What the attempt keeps of a run. Settlement builds the receipt from the stored answers, never from what the page wrote. */
export const evidenceOf = (outcome: CloudOutcome): Record<string, unknown> =>
  outcome.submitted ? boundedEvidence(outcome.report.filledFields.map((f) => f.fieldKey), outcome.report.confirmationText) : { detail: outcome.detail.slice(0, 64) };

/** How often a live run renews its heartbeat; the sweep closes an attempt 90 s after the last one (services/settle.ts). */
const HEARTBEAT_MS = 10_000;

const firstRow = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<T | undefined> => (await db().execute<T>(query)).rows[0] as T | undefined;

/**
 * The applier's processor (database-11): it reaches the database only through the definer functions of migration 0027 and
 * ends with a result on the attempt row. It never writes a status after the claim and never charges: settlement does, in
 * the worker. With a gate (the applier passes one; the tests call it bare) the run is admitted per ATS before the claim, so
 * a parked job leaves the application approved and unclaimed. Delivery is at least once: a re-delivery after completion, a
 * stall or a Redis loss finds the state and returns skipped. mark_browser_launched is the no-second-send invariant, and
 * BullMQ's `done` is only informational.
 */
export async function processCloudApply(job: Job<JobData["cloud-apply"]>, opts: { gate?: ApplyGate; token?: string; getPdf?: typeof snapshotPdf } = {}) {
  const row = await firstRow<AppliedJob>(sql`select status, attempt_no, user_id, apply_url, closed_at, approved_at from applier_job(${job.data.applicationId})`);
  // A job of an earlier attempt has nothing left to do. A job of the previous release has no number and means the current one.
  if (!row || (job.data.attemptNo !== undefined && job.data.attemptNo !== row.attempt_no)) return { skipped: true };

  const ats = atsOfApplyUrl(row.apply_url);
  // The operator flags (lib/flags.ts) are read before every claim, so a flip stops new claims within 10 s. A parked run
  // leaves the application approved and unclaimed; it resumes when the flag is lifted.
  if (row.status === "approved") {
    const flags = await getFlags();
    // Never read the table in this process (database blip at boot): the kill switches are unknown, so do not claim.
    if (!flags.loaded || flags.pauseCloudApply || flags.approvalsFrozen || (ats !== undefined && flags.extensionOnly.has(ats))) {
      logger.info({ jobId: job.id, ats }, "cloud apply parked by an ops flag");
      count("cloud.parked", 1, ats ?? "");
      await job.moveToDelayed(Date.now() + 15_000 + Math.floor(Math.random() * 5_000), opts.token);
      throw new DelayedError();
    }
  }
  const leave = opts.gate && ats ? await admitOrPark(opts.gate, ats, job, opts.token) : undefined;
  try {
    const outcome = await claimAndApply(job.data.applicationId, row, opts.getPdf ?? snapshotPdf);
    // A 429 on the apply page cools that ATS down on every replica; the other ATS keep running.
    if (opts.gate && ats && outcome?.detail === "http_429") await opts.gate.coolDown(ats).catch((err: unknown) => logger.warn({ err, ats }, "cool-down not recorded"));
    return outcome ? { submitted: outcome.submitted } : { skipped: true };
  } finally {
    // A slot that cannot be given back frees itself when its lease ends (APPLY_LIMITS.leaseMs).
    await leave?.().catch((err: unknown) => logger.warn({ err, ats }, "apply slot not released"));
  }
}

/**
 * Whether the job's own company is on the takedown blocklist, by board token or by any of its domains (migration 0034's
 * applier_job_company, since this role cannot read companies). No row: not a pending cloud send, which the claim refuses.
 */
async function blockedCompany(applicationId: string): Promise<boolean> {
  const c = await firstRow<{ ats: string; board_token: string; domains: string[] }>(sql`select ats, board_token, domains from applier_job_company(${applicationId})`);
  return c !== undefined && boardBlocked(await getFlags(), c.ats, c.board_token, c.domains);
}

interface AppliedJob extends Record<string, unknown> {
  status: "approved" | "submitting";
  attempt_no: number;
  user_id: string;
  apply_url: string;
  closed_at: string | Date | null;
  approved_at: string | Date | null;
}

/** Who holds an attempt: this process. The launch mark binds the attempt to it, and only the holder reads the payload. */
const workerIdentity = () => process.env.RAILWAY_REPLICA_ID ?? `applier-${process.pid}`;

/** A bad value or a privilege error will not heal; anything else (a Postgres restart, a dropped connection) may. */
const healable = (err: unknown) => !/^(22|23|42)/.test(((err as { cause?: { code?: string } }).cause ?? (err as { code?: string })).code ?? "");

/**
 * The result is the one write that cannot be replayed from anywhere else: past the mark no other delivery runs. So a real
 * `submitted` is worth waiting about a minute for through a Postgres restart. After that the throw fails the job, the
 * re-delivery loses the mark, and the sweep closes the attempt by its phase: safe, and only a late confirmation can recover it.
 */
export async function retryWhileHealable(write: () => Promise<unknown>, sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)), tries = 12): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await write();
      return;
    } catch (err) {
      if (i >= tries || !healable(err)) throw err;
      logger.warn({ err }, "attempt result not written yet; retrying");
      await sleep(5_000);
    }
  }
}

/**
 * The render step, after the mark and before the browser. It never ends the run: a failure travels to the page as a coded
 * reason, and only a page with a resume input fails on it (fillInBrowser), before `filling`. A row with no document skips
 * the queue. A claim moves attempt_no 0 to 1, so the number the render checks is at least 1.
 */
async function resumePdfFor(attemptId: string, worker: string, applicationId: string, attemptNo: number, getPdf: typeof snapshotPdf): Promise<{ pdf: ResumePdf | null; failure: string | null }> {
  const needs = await firstRow<{ needs: boolean }>(sql`select applier_needs_render(${attemptId}, ${worker}) as needs`);
  if (!needs?.needs) return { pdf: null, failure: null };
  try {
    return { pdf: await getPdf(applicationId, Math.max(attemptNo, 1), attemptId, worker), failure: null };
  } catch (err) {
    // Coded reasons only. A message that is not one of ours (an R2 or network error) is folded to one code, so no text of
    // the document or the URL can reach the evidence.
    const message = (err as Error).message;
    const failure = /^(render|pdf)_[a-z_]{1,40}$/.test(message) ? message : "render_unavailable";
    logger.warn({ applicationId, attemptId, reason: failure }, "snapshot render failed; the page decides whether the run can go on");
    return { pdf: null, failure };
  }
}

/**
 * Claims the application and runs it at most once. The launch mark comes first and decides everything: the delivery that
 * sets it owns the attempt and records its result, whatever the prechecks say. A delivery that loses it writes nothing,
 * because the attempt may be past the click, and "the plan lapsed" or "setup failed" would then say nothing was sent about a
 * send that reached the employer; the holder's report or the sweep, by the attempt's phase, ends it. A mark that throws
 * fails the job, so it retries. A crash before the mark leaves the attempt to the next delivery. Null: nothing to do.
 */
async function claimAndApply(applicationId: string, row: AppliedJob, getPdf: typeof snapshotPdf): Promise<{ submitted: boolean; detail?: string } | null> {
  const worker = workerIdentity();
  // The read above can be stale: a withdraw may land in between. Only the conditional claim decides.
  const claim = await firstRow<{ id: string | null }>(sql`select claim_cloud_attempt(${applicationId}, ${row.attempt_no}::int, ${worker}) as id`);
  const attemptId = claim?.id;
  if (!attemptId) return null;
  const launched = await firstRow<{ ok: boolean }>(sql`select mark_browser_launched(${attemptId}, ${worker}) as ok`);
  if (!launched?.ok) {
    logger.warn({ applicationId, attemptId }, "cloud apply re-delivered past its browser step: writes nothing and never clicks");
    return null;
  }
  // S4: 95% of approved cloud attempts start within 10 minutes (README Reliability).
  const approvedMs = row.approved_at ? new Date(row.approved_at).getTime() : null;
  slo("s4", approvedMs === null || Date.now() - approvedMs <= 10 * 60_000);

  let phase = "claimed" as "claimed" | "navigating" | "filling";
  const markPhase = (p: typeof phase) => db().execute(sql`select mark_attempt_phase(${attemptId}, ${p})`);
  const heartbeat = setInterval(() => void markPhase(phase).catch((err: unknown) => logger.warn({ err, attemptId }, "attempt heartbeat failed")), HEARTBEAT_MS);
  let outcome: CloudOutcome;
  try {
    const payload = await firstRow<{ answers: ApplicationAnswer[]; resume_lines: ResumeLine[]; cover_letter: string | null }>(sql`select answers, resume_lines, cover_letter from get_applier_payload(${attemptId}, ${worker})`);
    // Prechecks at claim (applications-v02): the plan may have lapsed, or the posting closed, since approval.
    if (!(await cloudAllowed(db(), row.user_id))) outcome = fail("plan_lapsed", "plan_lapsed");
    else if (row.closed_at) outcome = fail("posting_closed", "closed_in_catalog");
    // The takedown blocklist (lib/flags.ts) stops a run at once; the next poll also closes the board's jobs.
    else if (await blockedCompany(applicationId)) outcome = fail("posting_closed", "board_blocked");
    else if (!payload) outcome = fail("applier_error", "attempt_closed");
    else {
      const { pdf: resumePdf, failure: renderFailure } = await resumePdfFor(attemptId, worker, applicationId, row.attempt_no, getPdf);
      const input: FillInput = {
        applicationId,
        applyUrl: row.apply_url,
        answers: payload.answers,
        resumeLines: payload.resume_lines,
        coverLetter: payload.cover_letter,
        resumePdf,
        renderFailure,
        fillerSource: fillerSource(),
        onPhase: async (p) => {
          const marked = await firstRow<{ ok: boolean }>(sql`select mark_attempt_phase(${attemptId}, ${p}) as ok`);
          // The sweep closed this attempt as "nothing was sent": it must stay true. The throw ends the run before the fill.
          if (!marked?.ok) throw new Error("attempt closed");
          phase = p;
        },
      };
        outcome = await applierPool().run((browser) => fillInBrowser(browser, input));
    }
  } catch (err) {
    // fillInBrowser answers for its own page. What lands here came from around it: the launch, the filler bundle, the database,
    // or the pool after the run. Before `filling` nothing can have reached the employer; from `filling` on it may have.
    logger.error({ err, applicationId, phase }, "cloud apply run failed outside the page");
    outcome = phase === "filling" ? fail("unconfirmed", "run_interrupted") : fail("applier_error", "setup_failed");
  } finally {
    clearInterval(heartbeat);
  }

  const done = outcome;
  await retryWhileHealable(() => db().execute(sql`select record_attempt_result(${attemptId}, ${done.submitted ? "submitted" : "failed"}, ${done.submitted ? null : done.code}, ${JSON.stringify(evidenceOf(done))}::jsonb)`));
  // The outcome counters feed alert A-SUB-1 (jobs/alerts.ts); S5 is counted where the attempt settles.
  count("cloud.run", 1, outcome.submitted ? "submitted" : outcome.code);
  logger.info({ applicationId, attemptId, submitted: outcome.submitted, ...(outcome.submitted ? {} : { code: outcome.code, detail: outcome.detail }) }, "cloud apply result");
  return outcome.submitted ? { submitted: true } : { submitted: false, detail: outcome.detail };
}
