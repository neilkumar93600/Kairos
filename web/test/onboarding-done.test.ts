import { afterEach, describe, expect, it, vi } from "vitest";
import { doneState, pollMatches, POLL_BUDGET, POLL_EVERY_MS, SHOWN, shownMatches } from "@/lib/onboarding/finish";

const m = (id: string, status: string, score: number | null) => ({ id, status, score });

describe("shownMatches", () => {
  it("never shows a below-bar, skipped or unscored row", () => {
    const rows = [m("a", "new", 90), m("b", "below_bar", 70), m("c", "new", null), m("d", "skipped", 88)];
    expect(shownMatches(rows).map((r) => r.id)).toEqual(["a"]);
  });
  it("shows at most the display count", () => {
    const rows = Array.from({ length: SHOWN + 4 }, (_, i) => m(String(i), "new", 80));
    expect(shownMatches(rows)).toHaveLength(SHOWN);
  });
});

describe("doneState", () => {
  const base = { confirmedAny: true, available: 5, found: 0, polling: true };
  it("each state from its condition", () => {
    expect(doneState({ ...base, confirmedAny: false })).toBe("unconfirmed");
    expect(doneState({ ...base, available: 0 })).toBe("nocredits");
    expect(doneState({ ...base, found: 1 })).toBe("found");
    expect(doneState(base)).toBe("scoring");
    expect(doneState({ ...base, polling: false })).toBe("none");
  });
  it("a match already found shows even with no credits left", () => {
    expect(doneState({ ...base, available: 0, found: 2 })).toBe("found");
  });
});

describe("pollMatches", () => {
  afterEach(() => vi.useRealTimers());

  it("refreshes once per interval and stops at the budget", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const onEnd = vi.fn();
    pollMatches(refresh, onEnd);
    vi.advanceTimersByTime(POLL_EVERY_MS * (POLL_BUDGET + 10));
    expect(refresh).toHaveBeenCalledTimes(POLL_BUDGET);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("sends nothing after it is stopped (a match showed, or unmount)", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const onEnd = vi.fn();
    const stop = pollMatches(refresh, onEnd);
    vi.advanceTimersByTime(POLL_EVERY_MS);
    stop();
    vi.advanceTimersByTime(POLL_EVERY_MS * 10);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
  });
});
