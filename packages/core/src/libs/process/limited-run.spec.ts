import { limitedRun } from "@repo/core/libs/process/limited-run";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function bench() {
  const exited = Promise.withResolvers<{ code: number | null }>();
  const finish = vi.fn(() => Promise.resolve());
  const reap = vi.fn(() => {
    exited.resolve({ code: null });
    return Promise.resolve();
  });
  const run = limitedRun(
    { id: "one", exited: exited.promise },
    { timeoutMs: 1000, reap, finish },
  );
  return { exited, finish, reap, run };
}

describe("limitedRun", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends with the exit code of the program, after what is left to finish", async () => {
    const { exited, finish, reap, run } = bench();
    exited.resolve({ code: 3 });

    await expect(run.ended).resolves.toStrictEqual({
      exitCode: 3,
      timedOut: false,
    });
    expect(finish).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(5000);
    expect(reap).not.toHaveBeenCalled();
  });

  it("reaps the program at its limit, and says so", async () => {
    const { reap, run } = bench();
    vi.advanceTimersByTime(1000);

    await expect(run.ended).resolves.toStrictEqual({
      exitCode: null,
      timedOut: true,
    });
    expect(reap).toHaveBeenCalledWith("one");
  });

  it("reaps the program once cancelled", async () => {
    const { run } = bench();
    await run.cancel();

    await expect(run.ended).resolves.toStrictEqual({
      exitCode: null,
      timedOut: false,
    });
  });
});
