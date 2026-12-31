import { ClosableRun } from "@repo/core/libs/async/closable-run";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WAIT_MS = 5000;

describe("ClosableRun", () => {
  let rounds: PromiseWithResolvers<void>[];
  let failures: unknown[];
  let run: ClosableRun;

  beforeEach(() => {
    vi.useFakeTimers();
    rounds = [];
    failures = [];
    run = new ClosableRun({
      work: () => {
        const round = Promise.withResolvers<void>();
        rounds.push(round);
        return round.promise;
      },
      onFailure: (error) => {
        failures.push(error);
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function closing(): Promise<{ isDone: () => boolean }> {
    let done = false;
    void run.close(WAIT_MS).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    return { isDone: () => done };
  }

  it("runs one more round for all the calls made during a round", async () => {
    const first = run.run();
    const later = Promise.all([run.run(), run.run()]);
    rounds[0]?.resolve();
    await first;
    await vi.advanceTimersByTimeAsync(0);
    rounds[1]?.resolve();
    await later;

    expect(rounds).toHaveLength(2);
  });

  it("hands over the error of a round that failed, and runs again", async () => {
    const error = new Error("the disk is gone");
    const failed = run.run();
    rounds[0]?.reject(error);
    await failed;
    void run.run();

    expect(failures).toEqual([error]);
    expect(rounds).toHaveLength(2);
  });

  it("starts nothing once closed", async () => {
    await run.close(WAIT_MS);
    await run.run();

    expect(run.isClosed).toBe(true);
    expect(rounds).toEqual([]);
  });

  it("closes at once when no round is under way, and leaves no timer", async () => {
    const { isDone } = await closing();

    expect(isDone()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is closed for the round under way, and waits for it to end", async () => {
    void run.run();
    const { isDone } = await closing();

    expect(run.isClosed).toBe(true);
    expect(isDone()).toBe(false);
    rounds[0]?.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone()).toBe(true);
  });

  it("stops waiting for a round that does not end", async () => {
    void run.run();
    const { isDone } = await closing();

    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(isDone()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(isDone()).toBe(true);
  });
});
