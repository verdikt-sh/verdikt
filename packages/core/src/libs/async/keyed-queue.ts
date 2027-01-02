export class KeyedQueue {
  readonly #tails = new Map<string, Promise<unknown>>();

  public run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    const next = previous.catch(() => null).then(work);
    this.#tails.set(key, next);
    void next
      .finally(() => {
        if (this.#tails.get(key) === next) {
          this.#tails.delete(key);
        }
      })
      .catch(() => null);
    return next;
  }

  public keys(): string[] {
    return [...this.#tails.keys()];
  }

  public runAll<T>(
    keys: readonly string[],
    work: () => Promise<T>,
  ): Promise<T> {
    const alone = [...new Set(keys)]
      .toSorted()
      .reduceRight<() => Promise<T>>(
        (next, key) => () => this.run(key, next),
        work,
      );
    return alone();
  }
}
