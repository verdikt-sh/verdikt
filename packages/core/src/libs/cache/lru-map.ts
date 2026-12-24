import { SizedLru } from "@repo/core/libs/cache/sized-lru";

export class LruMap<Value> {
  readonly #values = new Map<string, Value>();
  readonly #uses: SizedLru;

  public constructor(capacity: number) {
    this.#uses = new SizedLru(capacity);
  }

  public get(key: string): Value | null {
    this.#uses.touch(key);
    return this.#values.get(key) ?? null;
  }

  public set(
    key: string,
    { value, size }: { value: Value; size: number },
  ): void {
    this.#values.set(key, value);
    for (const leaving of this.#uses.add(key, size)) {
      this.#values.delete(leaving);
    }
  }

  public delete(key: string): void {
    this.#uses.delete(key);
    this.#values.delete(key);
  }
}
