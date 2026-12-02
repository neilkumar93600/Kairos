import { z } from "zod";
import { MiB, SafeFetchError } from "../safe-fetch";
import { BoardNotFoundError, getJson, htmlToText, looksRemote, POSTING_MAX_BYTES, type AtsAdapter, type BoardRequest, type BoardResult, type NormalizedJob } from "./types";

const HOST = "boards-api.greenhouse.io";

const greenhouseJob = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.string(),
  updated_at: z.string().nullish(),
  first_published: z.string().nullish(),
  content: z.string().nullish(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  departments: z.array(z.object({ name: z.string() })).nullish(),
});
const greenhouseBoard = z.object({ jobs: z.array(greenhouseJob) });

/**
 * `absolute_url` often points at the employer's own careers page (e.g. stripe.com/jobs/search?gh_jid=...),
 * and boards with a custom domain redirect their hosted job page there. The embed URL serves the
 * application form itself for every board, so the extension and cloud applier fill that page.
 */
export function hostedFormUrl(boardToken: string, jobId: number): string {
  return `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(boardToken)}&token=${jobId}`;
}

export function normalizeGreenhouse(body: unknown, boardToken: string): NormalizedJob[] {
  return greenhouseBoard.parse(body).jobs.map((j) => {
    const location = j.location?.name ?? null;
    const published = j.first_published ?? j.updated_at;
    return {
      externalId: String(j.id),
      title: j.title.trim(),
      location,
      remote: looksRemote(location, j.title),
      department: j.departments?.[0]?.name ?? null,
      descriptionText: htmlToText(j.content ?? ""),
      applyUrl: hostedFormUrl(boardToken, j.id),
      postedAt: published ? new Date(published) : null,
      salaryMinUsd: null,
      salaryMaxUsd: null,
      raw: j,
    };
  });
}

/** A board listing more postings than this is read posting by posting (24 MiB / ~11 KB a posting is ~2,300; margin kept). */
export const FULL_READ_MAX = 1_500;
/** Postings one poll of a large board reads one by one, and the time it may spend on them (its lease is 10 minutes). */
export const FILL_MAX = 150;
export const FILL_BUDGET_MS = 4 * 60_000;

const greenhouseStub = z.object({ jobs: z.array(z.object({ id: z.number(), updated_at: z.string().nullish() })) });

/**
 * A large board (measured 2026-12: SpaceX 3,271 postings, 37 MB with descriptions and 3 MB without): only postings new
 * or changed since they were stored (req.known) are read, one rate-capped request each, at most FILL_MAX a poll. The
 * rest wait for the next poll, which the poller brings forward (partial). Without req.known (a close-only poll) it reads
 * none: the listing's ids are all a close needs.
 */
async function fillChanged(boardToken: string, req: BoardRequest, listed: z.infer<typeof greenhouseStub>["jobs"], etag: string | null): Promise<BoardResult> {
  const known = req.known ? await req.known() : undefined;
  const stale = known ? listed.filter((j) => known.get(String(j.id)) !== (j.updated_at ?? null)) : [];
  const postings: NormalizedJob[] = [];
  const started = Date.now();
  let done = 0;
  for (const j of stale.slice(0, FILL_MAX)) {
    if (Date.now() - started > FILL_BUDGET_MS) break;
    try {
      const posting = await greenhouse.fetchPosting(boardToken, String(j.id), { fetcher: req.fetcher });
      if (posting) postings.push(posting);
    } catch (err) {
      // Our own cap is full: keep what was read. Anything else (a 429 included) fails the poll as a whole.
      if (err instanceof SafeFetchError && err.code === "rate_capped") break;
      throw err;
    }
    done++;
  }
  const partial = done < stale.length;
  // A partial read keeps no ETag: the next poll must list again even if nothing changed on the board.
  return { kind: "listing", postings, listedIds: listed.map((j) => String(j.id)), partial, etag: partial ? null : etag };
}

/**
 * Public Job Board API, no key needed. Each poll first reads the listing without descriptions (GET .../jobs: ids and
 * updated_at, ~1 KB a posting), conditional on the stored ETag, so an unchanged board costs one small request. A changed
 * board of up to FULL_READ_MAX postings is then read whole with descriptions (GET .../jobs?content=true; measured 2026-11,
 * Databricks 926 postings and 10 MB, about 11 KB a posting, under a 24 MiB cap whose memory cost is in
 * services/safe-fetch.ts); a larger one posting by posting (fillChanged). Counting first means a known-large board never
 * starts a download it has to abandon: measured 2026-12, the request right after abandoning SpaceX's 37 MB stalled 25 s.
 * ponytail: assumes Greenhouse moves updated_at on any edit to a posting (not verified against their docs); an edit that
 * did not would wait for the poller's 1-in-96 refresh on a small board, and for the posting's next change on a large one.
 */
export const greenhouse: AtsAdapter = {
  provider: "greenhouse",
  async fetchBoard(boardToken, req = {}) {
    const base = `https://${HOST}/v1/boards/${encodeURIComponent(boardToken)}/jobs`;
    // 60 s: measured 2026-12, a large board's listing out of Greenhouse's cache took 34 s to its first byte (Anduril,
    // 2,621 postings), then 0.5 s while cached. A small board answers in well under a second either way.
    const light = await getJson(base, { host: HOST, maxBytes: 8 * MiB, timeoutMs: 60_000, etag: req.etag, fetcher: req.fetcher });
    if (light.status === 404) throw new BoardNotFoundError("greenhouse", boardToken);
    if (light.status === 304) return { kind: "not_modified" };
    const listed = greenhouseStub.parse(light.body).jobs;
    if (listed.length > FULL_READ_MAX) return fillChanged(boardToken, req, listed, light.etag);
    let full;
    try {
      full = await getJson(`${base}?content=true`, { host: HOST, maxBytes: 24 * MiB, timeoutMs: 20_000, fetcher: req.fetcher });
    } catch (err) {
      // Long descriptions pushed a mid-sized board over the cap: read it the large board's way.
      if (err instanceof SafeFetchError && err.code === "response_too_large") return fillChanged(boardToken, req, listed, light.etag);
      throw err;
    }
    if (full.status !== 200) throw new BoardNotFoundError("greenhouse", boardToken);
    // The light listing's ETag is the one kept: it is what the next poll sends.
    return { kind: "listing", postings: normalizeGreenhouse(full.body, boardToken), etag: light.etag };
  },
  /** Single-posting endpoint: GET boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}?content=true. */
  async fetchPosting(boardToken, postingId, req = {}) {
    const url = `https://${HOST}/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(postingId)}?content=true`;
    const res = await getJson(url, { host: HOST, maxBytes: POSTING_MAX_BYTES, fetcher: req.fetcher });
    if (res.status !== 200) return null;
    return normalizeGreenhouse({ jobs: [res.body] }, boardToken)[0] ?? null;
  },
};
