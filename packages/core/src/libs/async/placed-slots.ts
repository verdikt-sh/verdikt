interface Waiting {
  give: () => void;
  waitedEnough: boolean;
}

export class PlacedSlots {
  readonly #expected = new Set<number>();
  readonly #waiting = new Map<number, Waiting>();
  readonly #patience: () => Promise<void>;
  #free: number;

  public constructor(size: number, patience: () => Promise<void>) {
    this.#free = size;
    this.#patience = patience;
  }

  public expect(place: number): void {
    this.#expected.add(place);
  }

  public expectNoMore(place: number): void {
    this.#expected.delete(place);
    this.giveFree();
  }

  public async run<Result>(
    place: number,
    work: () => Promise<Result>,
  ): Promise<Result> {
    await this.taken(place);
    try {
      return await work();
    } finally {
      this.#free += 1;
      this.giveFree();
    }
  }

  private taken(place: number): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    const waiting: Waiting = { give: resolve, waitedEnough: false };
    this.#expected.delete(place);
    this.#waiting.set(place, waiting);
    this.giveFree();
    if (this.#waiting.has(place)) {
      void this.#patience().then(() => {
        waiting.waitedEnough = true;
        this.giveFree();
      });
    }
    return promise;
  }

  private giveFree(): void {
    while (this.#free > 0 && this.#waiting.size > 0) {
      const first = Math.min(...this.#waiting.keys());
      if (this.letsPass(first)) {
        return;
      }
      const waiting = this.#waiting.get(first);
      this.#waiting.delete(first);
      this.#free -= 1;
      waiting?.give();
    }
  }

  private letsPass(first: number): boolean {
    return (
      [...this.#expected].some((place) => place < first) &&
      ![...this.#waiting.values()].some(({ waitedEnough }) => waitedEnough)
    );
  }
}
