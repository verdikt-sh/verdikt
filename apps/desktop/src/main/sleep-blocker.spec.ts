import { beforeEach, describe, expect, it, vi } from "vitest";

import { SleepBlocker } from "./sleep-blocker.js";

class FakeHost {
  public readonly keepAwake: ((isAwake: boolean) => void)[] = [];
  public readonly gone: (() => void)[] = [];
  public readonly lost: (() => void)[] = [];

  public onKeepAwake(listener: (isAwake: boolean) => void): void {
    this.keepAwake.push(listener);
  }

  public onExit(listener: () => void): void {
    this.gone.push(listener);
  }

  public onLost(listener: () => void): void {
    this.lost.push(listener);
  }

  public tell(isAwake: boolean): void {
    for (const listener of this.keepAwake) {
      listener(isAwake);
    }
  }
}

describe("SleepBlocker", () => {
  let next: number;
  let held: Set<number>;
  let start: ReturnType<typeof vi.fn<(type: string) => number>>;
  let host: FakeHost;
  let sleepBlocker: SleepBlocker;

  beforeEach(() => {
    next = 0;
    held = new Set();
    start = vi.fn((_type: string) => {
      const id = next;
      next += 1;
      held.add(id);
      return id;
    });
    host = new FakeHost();
    sleepBlocker = new SleepBlocker({
      blocker: { start, stop: (id) => held.delete(id) },
      logger: { info: vi.fn() },
    });
    sleepBlocker.listen(host);
  });

  it("holds one block that lets the screen turn off, however often the host asks", () => {
    host.tell(true);
    host.tell(true);

    expect(start).toHaveBeenCalledExactlyOnceWith("prevent-app-suspension");
    expect(held.size).toBe(1);
  });

  it("releases it when the host says so, even the first one, whose id is 0, and holds again later", () => {
    host.tell(true);
    host.tell(false);
    expect(held.size).toBe(0);

    host.tell(false);
    host.tell(true);
    expect([...held]).toEqual([1]);
  });

  it.each<["gone" | "lost"]>([["gone"], ["lost"]])(
    "releases it when the host is %s",
    (end) => {
      host.tell(true);
      for (const listener of host[end]) {
        listener();
      }

      expect(held.size).toBe(0);
    },
  );

  it("releases it as the app quits, once", () => {
    host.tell(true);
    sleepBlocker.release();
    sleepBlocker.release();

    expect(held.size).toBe(0);
  });
});
