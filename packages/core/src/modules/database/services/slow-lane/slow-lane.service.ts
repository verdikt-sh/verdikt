import { AsyncLocalStorage } from "node:async_hooks";

export const SLOW_LANE_CONNECTIONS = 3;

export const LONGEST_TURN_WAIT_MS = 30_000;

interface SlowRead {
  order: number;
  signal: AbortSignal | null;
}

interface Waiter {
  order: number;
  start: () => void;
}

interface Connection {
  release: (error?: Error | boolean) => void;
}

export class SlowLaneService {
  readonly #read = new AsyncLocalStorage<SlowRead>();

  readonly #waiting = new Set<Waiter>();

  #free = SLOW_LANE_CONNECTIONS;

  #reads = 0;

  public run<Result>(
    signal: AbortSignal | null,
    work: () => Promise<Result>,
  ): Promise<Result> {
    this.#reads += 1;
    return this.#read.run({ order: this.#reads, signal }, work);
  }

  public async connect<Opened extends Connection>(
    open: () => Promise<Opened>,
  ): Promise<Opened> {
    const read = this.#read.getStore() ?? null;
    if (read === null) {
      return open();
    }
    await this.#enter(read);
    try {
      const connection = await open();
      const { release } = connection;
      connection.release = (error) => {
        release(error);
        this.#leave();
      };
      return connection;
    } catch (error) {
      this.#leave();
      throw error;
    }
  }

  async #enter({ order, signal }: SlowRead): Promise<void> {
    signal?.throwIfAborted();
    if (this.#free > 0) {
      this.#free -= 1;
      return;
    }
    const turn = Promise.withResolvers<undefined>();
    const waiter: Waiter = {
      order,
      start: () => {
        turn.resolve(undefined);
      },
    };
    const giveUp = (reason: unknown): void => {
      this.#waiting.delete(waiter);
      turn.reject(reason);
    };
    const leave = (): void => {
      giveUp(signal?.reason);
    };
    const tooLong = setTimeout(() => {
      giveUp(
        new Error(
          `a slow read waited ${String(LONGEST_TURN_WAIT_MS)} ms for a connection of the slow lane: too many slow reads, or one that waits for a second connection while it holds one`,
        ),
      );
    }, LONGEST_TURN_WAIT_MS);
    this.#waiting.add(waiter);
    signal?.addEventListener("abort", leave, { once: true });
    try {
      await turn.promise;
    } finally {
      clearTimeout(tooLong);
      signal?.removeEventListener("abort", leave);
    }
  }

  #leave(): void {
    const next = this.#oldest();
    if (next === null) {
      this.#free += 1;
      return;
    }
    this.#waiting.delete(next);
    next.start();
  }

  #oldest(): Waiter | null {
    let oldest: Waiter | null = null;
    for (const waiter of this.#waiting) {
      if (oldest === null || waiter.order < oldest.order) {
        oldest = waiter;
      }
    }
    return oldest;
  }
}
