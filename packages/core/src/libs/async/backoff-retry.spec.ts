import { BackoffRetry } from "@repo/core/libs/async/backoff-retry";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OPTIONS = { firstMs: 5_000, ceilingMs: 20_000 };

describe("BackoffRetry", () => {
  let retries: number;
  let backoff: BackoffRetry;

  beforeEach(() => {
    vi.useFakeTimers();
    retries = 0;
    backoff = new BackoffRetry(() => {
      retries += 1;
    }, OPTIONS);
  });

  afterEach(() => {
    backoff.dispose();
    vi.useRealTimers();
  });

  function failThenWait(ms: number): void {
    backoff.failed();
    vi.advanceTimersByTime(ms);
  }

  it("retries after a wait that doubles at each failure, up to its ceiling", () => {
    for (const waited of [5_000, 10_000, 20_000, 20_000]) {
      const before = retries;
      failThenWait(waited - 1);
      expect(retries).toBe(before);
      vi.advanceTimersByTime(1);
      expect(retries).toBe(before + 1);
    }
  });

  it("keeps one retry for failures that come while it waits", () => {
    backoff.failed();
    backoff.failed();

    vi.advanceTimersByTime(5_000);

    expect(retries).toBe(1);
  });

  it("retries after the first wait again once a try succeeded", () => {
    failThenWait(5_000);
    failThenWait(10_000);

    backoff.succeeded();
    failThenWait(5_000);

    expect(retries).toBe(3);
  });

  it("retries no more once it succeeded or was disposed of", () => {
    backoff.failed();
    backoff.succeeded();
    vi.advanceTimersByTime(60_000);
    backoff.failed();
    backoff.dispose();
    vi.advanceTimersByTime(60_000);

    expect(retries).toBe(0);
  });

  it("arms no retry for a failure that comes once disposed of", () => {
    backoff.dispose();
    backoff.failed();
    vi.advanceTimersByTime(60_000);

    expect(retries).toBe(0);
  });
});
