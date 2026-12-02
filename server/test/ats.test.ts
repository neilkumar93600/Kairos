import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ashby, normalizeAshby } from "../src/services/ats/ashby";
import { FILL_MAX, FULL_READ_MAX, greenhouse, normalizeGreenhouse } from "../src/services/ats/greenhouse";
import { lever, normalizeLever } from "../src/services/ats/lever";
import { BoardNotFoundError, type Fetcher } from "../src/services/ats/types";
import { normalizePosting } from "../src/services/normalize-posting";
import { MiB, SafeFetchError, type SafeFetchOptions } from "../src/services/safe-fetch";

const LEVER_ID = "0f6c1a3e-2b4d-4c5e-8f9a-1b2c3d4e5f60";
const ASHBY_ID = "9f8e7d6c-5b4a-4321-8fed-cba987654321";
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

describe("ATS normalizers", () => {
  it("normalizes Greenhouse postings, decoding HTML and detecting remote", () => {
    const [job] = normalizeGreenhouse(fixture("greenhouse"), "acme");
    expect(job).toMatchObject({
      externalId: "4012345",
      title: "Software Engineer, New Grad",
      remote: true,
      department: "Engineering",
      applyUrl: "https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4012345",
    });
    expect(job?.descriptionText).toContain("Build things & ship.");
    expect(job?.descriptionText).not.toContain("<");
    expect(job?.postedAt?.toISOString()).toBe("2026-09-30T13:00:00.000Z");
  });

  it("normalizes Lever postings with yearly USD salary", () => {
    const [job] = normalizeLever(fixture("lever"), "acme");
    expect(job).toMatchObject({ externalId: LEVER_ID, remote: false, salaryMinUsd: 120000, salaryMaxUsd: 160000, department: "Platform" });
    expect(job?.descriptionText).toContain("Node.js");
    expect(job?.descriptionText).not.toMatch(/<|&amp;/);
  });

  it("normalizes Ashby postings and skips unlisted ones", () => {
    const jobs = normalizeAshby(fixture("ashby"), "acme");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ externalId: ASHBY_ID, salaryMinUsd: 150000, salaryMaxUsd: 190000 });
  });

  // CISO mustFix 1(2): the board payload must not pick the host the cloud applier opens.
  it("builds the Lever and Ashby apply URLs from the board token and posting id, never the payload's applyUrl", () => {
    const evil = "https://169.254.169.254/latest/meta-data";
    const [l] = normalizeLever([{ ...fixture("lever")[0], applyUrl: evil, hostedUrl: "https://evil.example/x" }], "acme");
    expect(l?.applyUrl).toBe(`https://jobs.lever.co/acme/${LEVER_ID}/apply`);
    const board = fixture("ashby");
    board.jobs[0] = { ...board.jobs[0], applyUrl: evil, jobUrl: "https://evil.example/x" };
    expect(normalizeAshby(board, "acme")[0]?.applyUrl).toBe(`https://jobs.ashbyhq.com/acme/${ASHBY_ID}/application`);
  });

  // Golden fixture, Security round 1: a posting Postgres would refuse, end to end through the normalizer and normalizePosting.
  it("a board carrying NUL and control characters normalizes to rows Postgres accepts", () => {
    const [job] = normalizeGreenhouse(fixture("greenhouse-control-chars"), "acme");
    const row = normalizePosting(job!);
    expect(row).toMatchObject({ externalId: "4012399", title: "Software Engineer", titleLc: "software engineer", location: "Remote", locationLc: "remote", department: "Engineering" });
    expect(row.descriptionText).toBe("Build things.\nShip them.");
    for (const text of [row.title, row.location, row.department, row.descriptionText, JSON.stringify(row.raw)]) {
      expect(text).not.toContain("\u0000");
      expect(text).not.toContain("\\u0000");
    }
    expect(row.raw).toMatchObject({ id: 4012399, location: { name: "Remote" } });
  });

  it("drops a posting whose token or id would not survive job-url validation", () => {
    const lever1 = fixture("lever")[0];
    expect(normalizeLever([{ ...lever1, id: "../../other" }], "acme")).toEqual([]);
    expect(normalizeLever([{ ...lever1, id: `${LEVER_ID}?x=` }], "acme")).toEqual([]);
    expect(normalizeLever([lever1], "acme/evil")).toEqual([]);
    const board = fixture("ashby");
    board.jobs[0].id = "not-a-uuid";
    expect(normalizeAshby(board, "acme")).toEqual([]);
  });

  // safeFetchJson (CISO shouldFix): every adapter call names exactly its own API host, a byte cap and a timeout.
  it("sends every board request through the safe fetch with the exact host, a byte cap and a timeout", async () => {
    const seen: { url: string; opts: SafeFetchOptions }[] = [];
    const fetcher: Fetcher = async (url, opts) => {
      seen.push({ url, opts });
      return { status: 404 };
    };
    await greenhouse.fetchPosting("acme", "1", { fetcher });
    await lever.fetchPosting("acme", "1", { fetcher });
    await lever.fetchPosting("acme", "1", { fetcher, region: "eu" });
    await ashby.fetchPosting("acme", "1", { fetcher });
    await greenhouse.fetchBoard("acme", { fetcher }).catch(() => undefined);
    expect(seen.map((s) => [new URL(s.url).host, s.opts.allowedHosts])).toEqual([
      ["boards-api.greenhouse.io", ["boards-api.greenhouse.io"]],
      ["api.lever.co", ["api.lever.co"]],
      ["api.eu.lever.co", ["api.eu.lever.co"]],
      ["api.ashbyhq.com", ["api.ashbyhq.com"]],
      ["boards-api.greenhouse.io", ["boards-api.greenhouse.io"]],
    ]);
    for (const s of seen) {
      expect(s.opts.maxBytes).toBeGreaterThanOrEqual(2 * MiB);
      expect(s.opts.maxBytes).toBeLessThanOrEqual(24 * MiB);
      expect(s.opts.timeoutMs).toBeGreaterThan(0);
    }
    expect(seen[4]!.opts.maxBytes).toBe(8 * MiB); // a Greenhouse poll reads the listing without descriptions first
  });

  it("raises BoardNotFoundError on a 404 board, and answers not_modified on a 304 with the stored ETag sent", async () => {
    await expect(greenhouse.fetchBoard("gone", { fetcher: async () => ({ status: 404 }) })).rejects.toBeInstanceOf(BoardNotFoundError);
    let etag: string | null | undefined;
    const notModified: Fetcher = async (_u, o) => {
      etag = o.etag;
      return { status: 304 };
    };
    expect(await lever.fetchBoard("acme", { etag: 'W/"1"', fetcher: notModified })).toEqual({ kind: "not_modified" });
    expect(etag).toBe('W/"1"');
  });

  it("returns the listing with the response ETag", async () => {
    const fetcher: Fetcher = async () => ({ status: 200, body: fixture("greenhouse"), etag: 'W/"2"' });
    const r = await greenhouse.fetchBoard("acme", { fetcher });
    expect(r.kind === "listing" && r.postings.length === 1 && r.etag).toBe('W/"2"');
  });

  // matching-28: an EU Lever board is read from api.eu.lever.co and its apply links point at jobs.eu.lever.co.
  it("polls Lever EU boards on the EU host and builds EU apply links", async () => {
    const fetcher: Fetcher = async () => ({ status: 200, body: fixture("lever"), etag: null });
    const r = await lever.fetchBoard("acme", { fetcher, region: "eu" });
    expect(r.kind === "listing" && r.postings[0]!.applyUrl).toBe(`https://jobs.eu.lever.co/acme/${LEVER_ID}/apply`);
  });
});

// T-007.6: boards over the byte caps poll instead of failing every time (measured 2026-12: SpaceX 37 MB, Veeva 12 MB).
describe("large boards", () => {
  const ghJob = (id: number, updated = "2026-12-01T00:00:00Z") => ({ id, title: `Engineer ${id}`, absolute_url: `https://x.example/${id}`, updated_at: updated, content: `Build ${id}.` });
  const leverRow = (n: number) => ({ id: `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`, text: `Engineer ${n}`, hostedUrl: "https://jobs.lever.co/acme/x", categories: { location: "Remote" } });

  it("reads Lever in pages of 100, conditional on the first page only, and keeps an ETag only for a one-page board", async () => {
    const seen: { url: URL; etag: string | null | undefined }[] = [];
    const board = (total: number): Fetcher => async (url, opts) => {
      const u = new URL(url);
      seen.push({ url: u, etag: opts.etag });
      const skip = Number(u.searchParams.get("skip"));
      return { status: 200, body: Array.from({ length: Math.max(0, Math.min(100, total - skip)) }, (_, i) => leverRow(skip + i)), etag: `W/"${skip}"` };
    };
    const r = await lever.fetchBoard("acme", { etag: 'W/"old"', fetcher: board(230) });
    expect(r.kind === "listing" && r.postings.length).toBe(230);
    expect(r.kind === "listing" && r.etag).toBeNull();
    expect(seen.map((s) => [s.url.searchParams.get("skip"), s.url.searchParams.get("limit"), s.etag])).toEqual([["0", "100", 'W/"old"'], ["100", "100", null], ["200", "100", null]]);

    seen.length = 0;
    const one = await lever.fetchBoard("acme", { fetcher: board(40) });
    expect(seen).toHaveLength(1);
    expect(one.kind === "listing" && one.etag).toBe('W/"0"');
    // Exactly 100: one more page, empty, ends it.
    expect((await lever.fetchBoard("acme", { fetcher: board(100) })).kind).toBe("listing");
  });

  it("stops a Lever board past 50 pages as too large", async () => {
    const endless: Fetcher = async () => ({ status: 200, body: Array.from({ length: 100 }, (_, i) => leverRow(i)), etag: null });
    await expect(lever.fetchBoard("acme", { fetcher: endless })).rejects.toMatchObject({ code: "response_too_large" });
  });

  it("caps an Ashby board at 24 MiB with a 30 s timeout", async () => {
    let opts: SafeFetchOptions | undefined;
    await ashby.fetchBoard("acme", { fetcher: async (_u, o) => ((opts = o), { status: 304 }) });
    expect(opts).toMatchObject({ maxBytes: 24 * MiB, timeoutMs: 30_000 });
  });

  /**
   * A Greenhouse board: the listing without descriptions (304 when the ETag is W/"same"), the whole board with them
   * (or too large), and one posting at a time (rate_capped on failOn).
   */
  const ghBoard = (jobs: { id: number; updated_at: string }[], urls: string[], o: { fullTooLarge?: boolean; failOn?: number } = {}): Fetcher => async (url, opts) => {
    urls.push(`${new URL(url).pathname}${new URL(url).search}${opts.etag ? ` etag=${opts.etag}` : ""}`);
    const u = new URL(url);
    if (u.pathname.endsWith("/jobs") && u.searchParams.get("content") === "true") {
      if (o.fullTooLarge) throw new SafeFetchError("response_too_large");
      return { status: 200, body: { jobs: jobs.map((j) => ghJob(j.id, j.updated_at)) }, etag: 'W/"full"' };
    }
    if (u.pathname.endsWith("/jobs")) return opts.etag === 'W/"same"' ? { status: 304 } : { status: 200, body: { jobs }, etag: 'W/"light"' };
    const id = Number(u.pathname.split("/").pop());
    if (id === o.failOn) throw new SafeFetchError("rate_capped", undefined, 90_000);
    return { status: 200, body: ghJob(id, jobs.find((j) => j.id === id)!.updated_at), etag: null };
  };
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, updated_at: "x" }));

  it("Greenhouse: an unchanged board costs one conditional request on the listing without descriptions", async () => {
    const urls: string[] = [];
    expect(await greenhouse.fetchBoard("acme", { etag: 'W/"same"', fetcher: ghBoard(many(3), urls) })).toEqual({ kind: "not_modified" });
    expect(urls).toEqual(['/v1/boards/acme/jobs etag=W/"same"']);
  });

  it("Greenhouse: a changed board of up to FULL_READ_MAX postings is read whole, keeping the listing's ETag", async () => {
    const urls: string[] = [];
    const r = await greenhouse.fetchBoard("acme", { etag: 'W/"old"', fetcher: ghBoard(many(3), urls) });
    expect(r).toMatchObject({ kind: "listing", etag: 'W/"light"' });
    expect(r.kind === "listing" && r.postings.map((p) => p.descriptionText)).toEqual(["Build 1.", "Build 2.", "Build 3."]);
    expect(r.kind === "listing" && r.listedIds).toBeUndefined();
    expect(urls).toEqual(['/v1/boards/acme/jobs etag=W/"old"', "/v1/boards/acme/jobs?content=true"]);
  });

  it("Greenhouse: a board over FULL_READ_MAX never starts the whole read; only new and changed postings are read", async () => {
    const urls: string[] = [];
    const listed = many(FULL_READ_MAX + 1);
    const known = async () => new Map(listed.filter((j) => j.id !== 3).map((j) => [String(j.id), j.id === 2 ? "older" : "x"]));
    const r = await greenhouse.fetchBoard("acme", { fetcher: ghBoard(listed, urls), known });
    expect(r).toMatchObject({ kind: "listing", partial: false, etag: 'W/"light"' });
    expect(r.kind === "listing" && r.listedIds).toHaveLength(FULL_READ_MAX + 1);
    expect(r.kind === "listing" && r.postings.map((p) => [p.externalId, p.descriptionText])).toEqual([["2", "Build 2."], ["3", "Build 3."]]);
    expect(urls).toEqual(["/v1/boards/acme/jobs", "/v1/boards/acme/jobs/2?content=true", "/v1/boards/acme/jobs/3?content=true"]);
  });

  it("Greenhouse: a mid-sized board whose descriptions pass 24 MiB is read the large board's way", async () => {
    const urls: string[] = [];
    const r = await greenhouse.fetchBoard("acme", { fetcher: ghBoard(many(2), urls, { fullTooLarge: true }), known: async () => new Map() });
    expect(r).toMatchObject({ kind: "listing", listedIds: ["1", "2"], partial: false });
    expect(r.kind === "listing" && r.postings).toHaveLength(2);
    expect(urls).toHaveLength(4);
  });

  it("Greenhouse: reads at most FILL_MAX postings a poll, keeps no ETag when it stops short, and stops at a full rate cap", async () => {
    const capped = await greenhouse.fetchBoard("acme", { fetcher: ghBoard(many(FULL_READ_MAX + 1), []), known: async () => new Map() });
    expect(capped).toMatchObject({ partial: true, etag: null });
    expect(capped.kind === "listing" && capped.postings).toHaveLength(FILL_MAX);

    const stopped = await greenhouse.fetchBoard("acme", { fetcher: ghBoard(many(5), [], { fullTooLarge: true, failOn: 3 }), known: async () => new Map() });
    expect(stopped).toMatchObject({ partial: true, etag: null });
    expect(stopped.kind === "listing" && stopped.postings.map((p) => p.externalId)).toEqual(["1", "2"]);
  });

  it("Greenhouse: a close-only poll (no known) of a large board reads no posting, and a 429 mid-fill fails the poll", async () => {
    const urls: string[] = [];
    const r = await greenhouse.fetchBoard("acme", { fetcher: ghBoard(many(FULL_READ_MAX + 1), urls) });
    expect(r).toMatchObject({ postings: [], partial: false });
    expect(urls).toEqual(["/v1/boards/acme/jobs"]);
    const throttled: Fetcher = async (url) => {
      if (new URL(url).pathname.endsWith("/jobs")) return { status: 200, body: { jobs: many(FULL_READ_MAX + 1) }, etag: null };
      throw new SafeFetchError("throttled", 429);
    };
    await expect(greenhouse.fetchBoard("acme", { fetcher: throttled, known: async () => new Map() })).rejects.toMatchObject({ code: "throttled" });
  });
});
