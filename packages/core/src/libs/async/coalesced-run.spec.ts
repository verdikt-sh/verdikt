import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { describe, expect, it } from "vitest";

class HeldWork {
  public runs = 0;
  public failures: (Error | null)[] = [];
  private gates: PromiseWithResolvers<void>[] = [];

  public work = async (): Promise<void> => {
    this.runs += 1;
    const gate = Promise.withResolvers<void>();
    this.gates.push(gate);
    await gate.promise;
    const failure = this.failures.shift() ?? null;
    if (failure !== null) {
      throw failure;
    }
  };

  public release(): void {
    for (const gate of this.gates.splice(0)) {
      gate.resolve();
    }
  }
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.resolve();
  }
}

describe("CoalescedRun", () => {
  it("runs the work once for a request, and once more for every request made while it runs", async () => {
    const held = new HeldWork();
    const run = new CoalescedRun(held.work);

    const first = run.run();
    const second = run.run();
    const third = run.run();
    await settle();
    expect(held.runs).toBe(1);

    held.release();
    await settle();
    expect(held.runs).toBe(2);
    held.release();

    await expect(Promise.all([first, second, third])).resolves.toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(held.runs).toBe(2);
  });

  it("answers a request made while the work runs only once the next run is done", async () => {
    const held = new HeldWork();
    const run = new CoalescedRun(held.work);
    const answered: string[] = [];

    void run.run().then(() => answered.push("first"));
    void run.run().then(() => answered.push("second"));
    await settle();
    held.release();
    await settle();

    expect(answered).toEqual(["first"]);
    held.release();
    await settle();
    expect(answered).toEqual(["first", "second"]);
  });

  it("gives a failed run's error to its own callers only, and still runs what was asked meanwhile", async () => {
    const held = new HeldWork();
    held.failures = [new Error("disk full")];
    const run = new CoalescedRun(held.work);

    const failed = run.run();
    const pending = run.run();
    await settle();
    held.release();
    await expect(failed).rejects.toThrow("disk full");
    await settle();
    held.release();

    await expect(pending).resolves.toBeUndefined();
    expect(held.runs).toBe(2);
  });

  it("runs again after a run that failed", async () => {
    const run = new CoalescedRun(() => {
      throw new Error("no worktree");
    });

    await expect(run.run()).rejects.toThrow("no worktree");
    await expect(run.run()).rejects.toThrow("no worktree");
  });

  it("never runs twice at once for a caller that asks again as its run ends, while another request waits", async () => {
    let atOnce = 0;
    let mostAtOnce = 0;
    const run = new CoalescedRun(async () => {
      atOnce += 1;
      mostAtOnce = Math.max(mostAtOnce, atOnce);
      await settle();
      atOnce -= 1;
    });
    const askTwice = async (): Promise<void> => {
      await run.run();
      await run.run();
    };

    await Promise.all([askTwice(), run.run()]);

    expect(mostAtOnce).toBe(1);
  });
});
