import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hasTestDb } from "./helpers/test-db";

/**
 * T-007.6 / T-007.PT condition 2 against a real Redis: at most one request a second per ATS provider, shared by every
 * caller. Skips with the other integration tests when there is no test database (ci.yml runs Redis next to it).
 */
const hasRedis = hasTestDb;

const { MAX_WAIT_MS, redisRateCap, setRateCap, takeSlot } = await import("../src/services/ats/rate-cap");
const { redis } = await import("../src/lib/redis");

describe.skipIf(!hasRedis)("per-provider rate cap in Redis", () => {
  beforeEach(async () => {
    await redis().del("kairos:ats_rate:greenhouse", "kairos:ats_rate:lever", "kairos:ats_rate:ashby");
    setRateCap(redisRateCap());
  });
  afterAll(async () => {
    setRateCap(undefined);
    await redis().quit();
  });

  it("spaces 5 concurrent requests to one provider at least INTERVAL_MS apart, the US and EU Lever hosts together", async () => {
    const started = Date.now();
    const sent: number[] = [];
    const hosts = ["api.lever.co", "api.eu.lever.co", "api.lever.co", "api.eu.lever.co", "api.lever.co"];
    await Promise.all(hosts.map((h) => takeSlot(h).then(() => sent.push(Date.now()))));
    sent.sort((a, b) => a - b);
    // The promise is at most one request a second. Slots are INTERVAL_MS apart on Redis's clock; a loaded event loop can
    // send one a little late and the next on time, which the 100 ms margin absorbs (measured 1,083 ms under a full test run).
    for (let i = 1; i < sent.length; i++) expect(sent[i]! - sent[i - 1]!).toBeGreaterThanOrEqual(1_000);
    expect(sent[0]! - started).toBeLessThan(500);
    await expect(takeSlot("evil.example")).rejects.toMatchObject({ code: "ssrf_host" });
  }, 20_000);

  it("keeps providers apart: Lever and Ashby do not wait behind a busy Greenhouse", async () => {
    await Promise.all(Array.from({ length: 10 }, () => redisRateCap().reserve("greenhouse")));
    expect(await redisRateCap().reserve("lever")).toBeLessThan(50);
    expect(await redisRateCap().reserve("ashby")).toBeLessThan(50);
  });

  it("refuses a caller that would wait over MAX_WAIT_MS, reserving nothing", async () => {
    const [sec, micro] = await redis().time();
    const redisNow = Number(sec) * 1000 + Math.floor(Number(micro) / 1000);
    await redis().set("kairos:ats_rate:ashby", String(redisNow + MAX_WAIT_MS + 30_000), "PX", 5 * 60_000);
    await expect(redisRateCap().reserve("ashby")).rejects.toMatchObject({ code: "rate_capped" });
    const err = await redisRateCap().reserve("ashby").catch((e: { retryAfterMs: number }) => e);
    expect((err as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(MAX_WAIT_MS);
    expect(Number(await redis().get("kairos:ats_rate:ashby"))).toBe(redisNow + MAX_WAIT_MS + 30_000);
  });
});
