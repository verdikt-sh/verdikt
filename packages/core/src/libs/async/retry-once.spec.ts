import { RetryOnce } from "@repo/core/libs/async/retry-once";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OPTIONS = { unsaidMs: 5_000, ceilingMs: 120_000 };

function timersHoldingTheApp(): number {
  return process
    .getActiveResourcesInfo()
    .filter((resource) => resource === "Timeout").length;
}

describe("RetryOnce", () => {
  let retries: number;
  let once: RetryOnce;

  beforeEach(() => {
    vi.useFakeTimers();
    retries = 0;
    once = new RetryOnce(() => {
      retries += 1;
    }, OPTIONS);
  });

  afterEach(() => {
    once.stop();
    vi.useRealTimers();
  });

  it.each([
    { said: 3_000, waited: 3_000 },
    { said: 600_000, waited: 120_000 },
    { said: null, waited: 5_000 },
  ])(
    "retries $waited ms after a refusal that asked to wait $said ms",
    ({ said, waited }) => {
      once.refused(said);

      vi.advanceTimersByTime(waited - 1);
      expect(retries).toBe(0);
      vi.advanceTimersByTime(1);
      expect(retries).toBe(1);
    },
  );

  it("keeps one retry for refusals that come while it waits", () => {
    once.refused(3_000);
    once.refused(1_000);

    vi.advanceTimersByTime(10 * 60_000);

    expect(retries).toBe(1);
  });

  it("retries no more once its retry was refused too, until another trigger", () => {
    once.refused(3_000);
    vi.advanceTimersByTime(3_000);

    once.refused(3_000);
    vi.advanceTimersByTime(10 * 60_000);
    expect(retries).toBe(1);

    once.triggered();
    once.refused(3_000);
    vi.advanceTimersByTime(3_000);
    expect(retries).toBe(2);
  });

  it("never retries once stopped", () => {
    once.refused(3_000);
    once.stop();

    vi.advanceTimersByTime(10 * 60_000);

    expect(retries).toBe(0);
  });

  it("retries a refusal that comes after a stop ended the wait of another", () => {
    once.refused(3_000);
    once.stop();

    once.refused(3_000);
    vi.advanceTimersByTime(3_000);

    expect(retries).toBe(1);
  });

  it("stays spent when its own retry counts as a trigger and is refused", () => {
    const self = new RetryOnce(() => {
      retries += 1;
      self.triggered();
    }, OPTIONS);
    self.refused(3_000);
    vi.advanceTimersByTime(3_000);

    self.refused(3_000);
    vi.advanceTimersByTime(10 * 60_000);

    expect(retries).toBe(1);
  });

  it("never keeps the app running for a retry", () => {
    vi.useRealTimers();
    const before = timersHoldingTheApp();

    once.refused(60_000);

    expect(timersHoldingTheApp()).toBe(before);
  });
});
