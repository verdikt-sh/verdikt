import { getEventListeners } from "node:events";

import { Wake } from "@repo/core/libs/async/wake";
import { describe, expect, it } from "vitest";

async function isWoken(waiting: Promise<unknown>): Promise<boolean> {
  const later = new Promise(setImmediate);
  return Promise.race([waiting.then(() => true), later.then(() => false)]);
}

describe("Wake", () => {
  it("wakes everyone who waits, at each ring", async () => {
    const wake = new Wake();
    const { signal } = new AbortController();

    for (const after of [0, 1]) {
      const waiting = [
        wake.next({ after, signal }),
        wake.next({ after, signal }),
        wake.next({ after }),
      ];
      await expect(isWoken(Promise.race(waiting))).resolves.toBe(false);
      wake.ring();
      await expect(isWoken(Promise.all(waiting))).resolves.toBe(true);
    }
  });

  it("does not lose a ring that comes between two waits", async () => {
    const wake = new Wake();
    const seen = wake.count;
    wake.ring();

    await expect(isWoken(wake.next({ after: seen }))).resolves.toBe(true);
    await expect(isWoken(wake.next({ after: wake.count }))).resolves.toBe(
      false,
    );
  });

  it("ends the wait of the one who aborts, and of nobody else", async () => {
    const wake = new Wake();
    const controller = new AbortController();
    const { signal } = controller;
    const aborted = wake.next({ after: 0, signal });
    const other = wake.next({ after: 0 });

    controller.abort();

    await expect(isWoken(aborted)).resolves.toBe(true);
    await expect(isWoken(wake.next({ after: 0, signal }))).resolves.toBe(true);
    await expect(isWoken(other)).resolves.toBe(false);
  });

  it("leaves no listener on the signal once a wait ends, by a ring or by an abort", async () => {
    const wake = new Wake();
    const controller = new AbortController();
    const { signal } = controller;
    const listeners = (): number => getEventListeners(signal, "abort").length;

    const rung = wake.next({ after: 0, signal });
    expect(listeners()).toBe(1);
    wake.ring();
    await rung;
    expect(listeners()).toBe(0);

    const aborted = wake.next({ after: 1, signal });
    expect(listeners()).toBe(1);
    controller.abort();
    await aborted;
    await wake.next({ after: 1, signal });
    expect(listeners()).toBe(0);
  });
});
