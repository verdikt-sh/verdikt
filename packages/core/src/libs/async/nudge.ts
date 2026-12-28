export class Nudge {
  #count = 0;
  #next = Promise.withResolvers<void>();

  public get count(): number {
    return this.#count;
  }

  public ring(): void {
    this.#count += 1;
    const rung = this.#next;
    this.#next = Promise.withResolvers<void>();
    rung.resolve();
  }

  public after(seen: number): Promise<void> {
    return this.#count > seen ? Promise.resolve() : this.#next.promise;
  }
}
