import { ClockService } from "@repo/core/modules/clock/clock.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "org-1";
const SECOND_MS = 1_000;

describe("SyncRetryService", () => {
  let now: number;
  let clock: ClockService;
  let retries: SyncRetryService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    now = Date.parse("2026-11-14T10:00:00.000Z");
    clock = new ClockService({
      now: () => new Date(now),
      timer: () => ({ cancel: vi.fn() }),
      elapsed: () => 0,
      timeZone: () => "UTC",
    });
    retries = new SyncRetryService(clock);
  });

  afterEach(() => {
    retries.stopAll();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("holds the sends without holding the pulls, and longer at each failure", () => {
    retries.holdSends(ORG, null);
    expect([retries.sendsHeld(ORG), retries.pullsHeld(ORG)]).toEqual([
      true,
      false,
    ]);

    now += 5 * SECOND_MS;
    expect(retries.sendsHeld(ORG)).toBe(false);
    retries.holdSends(ORG, null);
    now += 9 * SECOND_MS;
    expect(retries.sendsHeld(ORG)).toBe(true);
    now += SECOND_MS;
    expect(retries.sendsHeld(ORG)).toBe(false);
  });

  it("starts again from the first wait once a send passed", () => {
    for (let failures = 0; failures < 3; failures += 1) {
      retries.holdSends(ORG, null);
    }
    retries.sendsPassed(ORG);
    expect(retries.sendsHeld(ORG)).toBe(false);

    retries.holdSends(ORG, null);
    now += 5 * SECOND_MS;
    expect(retries.sendsHeld(ORG)).toBe(false);
  });

  it("wakes the engine when the first wait ends, and not once stopped", () => {
    const wake = vi.fn();
    retries.holdPulls(ORG, null);
    retries.arm(ORG, { unsentAt: null, wake });

    vi.advanceTimersByTime(5 * SECOND_MS - 1);
    expect(wake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledOnce();

    retries.arm(ORG, { unsentAt: null, wake });
    retries.stop(ORG);
    vi.advanceTimersByTime(60 * SECOND_MS);
    expect(wake).toHaveBeenCalledOnce();
  });

  it("asks a server another call says is down at most once every five seconds, until the network comes back", () => {
    const wake = vi.fn();
    retries.probed(ORG);
    retries.arm(ORG, { unsentAt: null, wake });
    expect(retries.probesHeld(ORG)).toBe(true);
    expect(retries.pullsHeld(ORG)).toBe(false);

    vi.advanceTimersByTime(5 * SECOND_MS);
    expect(wake).toHaveBeenCalledOnce();

    retries.release(ORG);
    expect(retries.probesHeld(ORG)).toBe(false);
  });

  it("ends a wait that was waited for, even when the clock went back meanwhile", () => {
    retries.holdSends(ORG, null);
    retries.arm(ORG, { unsentAt: null, wake: vi.fn() });
    now -= SECOND_MS;

    vi.advanceTimersByTime(5 * SECOND_MS);

    expect(retries.sendsHeld(ORG)).toBe(false);
  });

  it("tries again a wait that ended during a pass that did not try it", () => {
    const wake = vi.fn();
    retries.holdSends(ORG, null);
    now += 8 * SECOND_MS;
    retries.arm(ORG, { unsentAt: null, wake });

    vi.advanceTimersByTime(5 * SECOND_MS);
    expect(wake).toHaveBeenCalledOnce();

    retries.arm(ORG, { unsentAt: null, wake });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs again a pass this device broke, less and less often, until one ends", () => {
    const wake = vi.fn();
    retries.passBroke(ORG);
    retries.passBroke(ORG);
    retries.arm(ORG, { unsentAt: null, wake });
    expect(retries.sendsHeld(ORG)).toBe(false);

    vi.advanceTimersByTime(10 * SECOND_MS - 1);
    expect(wake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledOnce();

    retries.passEnded(ORG);
    retries.arm(ORG, { unsentAt: null, wake });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs no timer while nothing failed", () => {
    retries.arm(ORG, { unsentAt: null, wake: vi.fn() });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("tries an unsent write no sooner than the sends may go", () => {
    const wake = vi.fn();
    retries.holdSends(ORG, 60 * SECOND_MS);
    retries.arm(ORG, { unsentAt: clock.now(), wake });

    vi.advanceTimersByTime(59 * SECOND_MS);
    expect(wake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SECOND_MS);
    expect(wake).toHaveBeenCalledOnce();
  });
});
