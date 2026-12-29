export interface WakeOptions {
  after: number;
  signal?: AbortSignal | undefined;
}

export class Wake {
  readonly #waiting = new Set<() => void>();
  #count = 0;

  public get count(): number {
    return this.#count;
  }

  public ring(): void {
    this.#count += 1;
    for (const end of this.#waiting) {
      end();
    }
  }

  public next({ after, signal }: WakeOptions): Promise<void> {
    if (this.#count > after || signal?.aborted === true) {
      return Promise.resolve();
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    const end = (): void => {
      this.#waiting.delete(end);
      signal?.removeEventListener("abort", end);
      resolve();
    };
    this.#waiting.add(end);
    signal?.addEventListener("abort", end, { once: true });
    return promise;
  }
}
