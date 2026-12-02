import type { AtsProvider } from "@auto-career/shared";
import { redis } from "../../lib/redis";
import { SafeFetchError } from "../safe-fetch";

/**
 * The per-provider request cap (T-007.PT condition 2: at most 1 request a second to each ATS, across every worker and
 * replica). Every board request on the real network takes a slot first (services/ats/types.ts getJson). A slot is a
 * reservation in Redis: one script reads Redis's own clock, hands out the next free instant at least INTERVAL_MS after
 * the last one handed out, and the caller sleeps until it. Concurrent callers get distinct slots, so the cap holds
 * however many polls run at once; Redis's clock is the only clock, so replica clock skew cannot squeeze two together.
 */

/** 1.1 s, not 1 s: a request can leave a little late after its slot, and the next one on time. */
export const INTERVAL_MS = 1_100;
/** A caller would wait longer than this: it is refused (SafeFetchError "rate_capped") and tries later, rather than hold a worker. */
export const MAX_WAIT_MS = 60_000;

/** Every API host the adapters call, by provider: the EU Lever API counts against Lever. */
export const PROVIDER_OF_HOST: Readonly<Record<string, AtsProvider>> = {
  "boards-api.greenhouse.io": "greenhouse",
  "api.lever.co": "lever",
  "api.eu.lever.co": "lever",
  "api.ashbyhq.com": "ashby",
};

export interface RateCap {
  /** Milliseconds to wait before sending; the slot is taken. Throws SafeFetchError("rate_capped") when the wait would pass MAX_WAIT_MS. */
  reserve(provider: AtsProvider): Promise<number>;
}

// KEYS[1] slot key; ARGV interval, max wait. Returns the wait (>= 0), or -wait when refused (nothing reserved).
const RESERVE = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local slot = math.max(now, tonumber(redis.call('GET', KEYS[1]) or '0'))
local wait = slot - now
if wait > tonumber(ARGV[2]) then return -wait end
redis.call('SET', KEYS[1], slot + tonumber(ARGV[1]), 'PX', wait + tonumber(ARGV[1]) + 1000)
return wait`;

export function redisRateCap(): RateCap {
  return {
    async reserve(provider) {
      const wait = Number(await redis().eval(RESERVE, 1, `kairos:ats_rate:${provider}`, INTERVAL_MS, MAX_WAIT_MS));
      // -0 cannot come back: a refusal is a wait over MAX_WAIT_MS.
      if (wait < 0) throw new SafeFetchError("rate_capped", undefined, -wait);
      return wait;
    },
  };
}

let cap: RateCap | undefined;
/** Tests stand in a fake. */
export function setRateCap(next: RateCap | undefined): void {
  cap = next;
}

/** Waits for this host's provider slot. A host outside PROVIDER_OF_HOST is refused by safeFetchJson's allowlist anyway. */
export async function takeSlot(host: string, sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<void> {
  const provider = PROVIDER_OF_HOST[host];
  if (!provider) throw new SafeFetchError("ssrf_host");
  const wait = await (cap ??= redisRateCap()).reserve(provider);
  if (wait > 0) await sleep(wait);
}
