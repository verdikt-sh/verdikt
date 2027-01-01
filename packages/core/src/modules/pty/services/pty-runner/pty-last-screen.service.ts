import {
  setImmediate as nextTurn,
  setTimeout as sleep,
} from "node:timers/promises";

import type { PtyScreen } from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";

export const LAST_SCREEN_QUIET_MS = 1000;

export const LAST_SCREEN_AT_LATEST_MS = 10_000;

export const ASKED_SCREEN_QUIET_MS = 500;

export const ASKED_SCREEN_AT_LATEST_MS = 1400;

const FRAME_QUIET_MS = 10;

const FRAME_WAITS = 5;

export class PtyLastScreen {
  private readonly handed = Promise.withResolvers<void>();
  private started = false;
  private done = false;
  private disposeWhenDone = false;
  private kept: string | null = null;
  private changedAt = 0;
  private changes = 0;
  private due: { since: number; timer: NodeJS.Timeout } | null = null;

  public constructor(
    private readonly screen: PtyScreen,
    private readonly keep: (screen: string) => void,
  ) {}

  public get handedOver(): Promise<void> {
    return this.handed.promise;
  }

  public changed(): void {
    if (this.started) {
      return;
    }
    this.changedAt = performance.now();
    this.changes += 1;
    if (this.due === null) {
      this.wait(this.changedAt, LAST_SCREEN_QUIET_MS);
    }
  }

  public async frameEnded(): Promise<void> {
    for (let wait = 0; wait < FRAME_WAITS; wait += 1) {
      const { changes } = this;
      await sleep(FRAME_QUIET_MS);
      if (this.changes === changes) {
        return;
      }
    }
  }

  public async handOverOnceQuiet(isBehind: () => boolean): Promise<void> {
    await this.quietFromNow(isBehind);
    if (!this.started) {
      await this.parsedAndHandedOver();
    }
    if (this.started) {
      await this.handedOver;
    }
  }

  public capture(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.stopWaiting();
    this.screen.write("", () => {
      try {
        this.handOver();
      } finally {
        this.done = true;
        if (this.disposeWhenDone) {
          this.screen.dispose();
        }
        this.handed.resolve();
      }
    });
  }

  public dispose(): void {
    this.stopWaiting();
    if (this.done) {
      this.screen.dispose();
    } else {
      this.disposeWhenDone = true;
    }
  }

  private async quietFromNow(isBehind: () => boolean): Promise<void> {
    const askedAt = performance.now();
    const until = askedAt + ASKED_SCREEN_AT_LATEST_MS;
    for (;;) {
      const now = performance.now();
      if (this.started || now >= until) {
        return;
      }
      const left =
        Math.max(askedAt, this.changedAt) + ASKED_SCREEN_QUIET_MS - now;
      if (left > 0) {
        await sleep(Math.min(left, until - now));
      } else if (isBehind()) {
        await sleep(FRAME_QUIET_MS);
      } else {
        const { changes } = this;
        await nextTurn();
        if (this.changes === changes) {
          return;
        }
      }
    }
  }

  private parsedAndHandedOver(): Promise<void> {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.screen.write("", () => {
      try {
        if (!this.started) {
          this.handOver();
        }
        resolve();
      } catch (error) {
        reject(error);
      }
    });
    return promise;
  }

  private wait(since: number, ms: number): void {
    const timer = setTimeout(() => {
      this.captureOnceQuiet(since);
    }, ms);
    timer.unref();
    this.due = { since, timer };
  }

  private captureOnceQuiet(since: number): void {
    const now = performance.now();
    const left = Math.min(
      this.changedAt + LAST_SCREEN_QUIET_MS - now,
      since + LAST_SCREEN_AT_LATEST_MS - now,
    );
    if (left > 0) {
      this.wait(since, left);
      return;
    }
    this.due = null;
    this.screen.write("", () => {
      if (!this.started) {
        this.handOver();
      }
    });
  }

  private handOver(): void {
    const last = this.screen.last();
    if (last !== null && last !== this.kept) {
      this.kept = last;
      this.keep(last);
    }
  }

  private stopWaiting(): void {
    if (this.due !== null) {
      clearTimeout(this.due.timer);
      this.due = null;
    }
  }
}
