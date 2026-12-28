import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NORTHWIND = "northwind";
const CONTOSO = "contoso";

async function flushed(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function settledAfterFlush(promise: Promise<void>): Promise<boolean> {
  let settled = false;
  void promise.then(() => {
    settled = true;
  });
  await flushed();
  return settled;
}

describe("SyncRunnersService", () => {
  let logger: FakeLoggerAdapter;
  let runners: SyncRunnersService;
  let started: string[];
  let ends: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    logger = new FakeLoggerAdapter();
    runners = new SyncRunnersService(new LoggingService(logger));
    started = [];
    ends = [];
    runners.serve(({ orgId }) => {
      started.push(orgId);
      const { promise, resolve } = Promise.withResolvers<void>();
      ends.push(resolve);
      return promise;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs one organisation once at a time, and another beside it", async () => {
    void runners.wake(NORTHWIND);
    void runners.wake(NORTHWIND);
    void runners.wake(CONTOSO);
    await flushed();
    expect(started).toEqual([NORTHWIND, CONTOSO]);

    ends[0]?.();
    await flushed();

    expect(started).toEqual([NORTHWIND, CONTOSO, NORTHWIND]);
  });

  it("removes a runner only once its run ended, the one asked for meanwhile included, and never runs two of them", async () => {
    void runners.wake(NORTHWIND);
    const removed = runners.remove(NORTHWIND);
    void runners.wake(NORTHWIND);
    await flushed();
    expect(started).toEqual([NORTHWIND]);

    ends[0]?.();
    expect(await settledAfterFlush(removed)).toBe(false);
    expect(started).toEqual([NORTHWIND, NORTHWIND]);

    ends[1]?.();
    expect(await settledAfterFlush(removed)).toBe(true);
  });

  it("tells the run in flight to stop when its runner is removed or closed", async () => {
    const signals: AbortSignal[] = [];
    runners.serve(async ({ signal, nudge }) => {
      signals.push(signal);
      while (!signal.aborted) {
        await nudge.after(nudge.count);
      }
    });

    void runners.wake(NORTHWIND);
    void runners.wake(CONTOSO);
    await flushed();
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);

    expect(await settledAfterFlush(runners.remove(NORTHWIND))).toBe(true);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    expect(await settledAfterFlush(runners.close())).toBe(true);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  });

  it("nudges the run in flight, which is not made to wait for the next one", async () => {
    let heard = 0;
    runners.serve(async ({ nudge, signal }) => {
      while (!signal.aborted) {
        await nudge.after(nudge.count);
        heard += 1;
      }
    });

    void runners.wake(NORTHWIND);
    await flushed();
    const before = heard;
    void runners.wake(NORTHWIND);
    await flushed();
    const after = heard;
    await runners.close();

    expect(after - before).toBe(1);
  });

  it("closes once every run in flight ended, and runs nothing after", async () => {
    void runners.wake(NORTHWIND);
    void runners.wake(NORTHWIND);
    const closed = runners.close();
    expect(runners.isClosed).toBe(true);
    expect(await settledAfterFlush(closed)).toBe(false);

    ends[0]?.();
    expect(await settledAfterFlush(closed)).toBe(true);
    await runners.wake(CONTOSO);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(started).toEqual([NORTHWIND]);
  });

  it("logs a run that fails, and runs again at the next wake", async () => {
    runners.serve(({ orgId }) => {
      started.push(orgId);
      return Promise.reject(new Error("the database is busy"));
    });

    await runners.wake(NORTHWIND);
    await runners.wake(NORTHWIND);

    expect(started).toHaveLength(2);
    expect(logger.messages("warn")).toContain("the sync engine could not run");
  });
});
