import { VersionedStream } from "@repo/core/libs/async/versioned-stream";

export interface WatchFilledOptions {
  signal?: AbortSignal | undefined;
}

export class WatchedSet<Item> implements Iterable<Item> {
  private readonly items = new Set<Item>();
  private readonly filled = new VersionedStream<boolean>({
    same: (shown, value) => shown === value,
  });

  public constructor() {
    this.filled.publish(false);
  }

  public get size(): number {
    return this.items.size;
  }

  public has(item: Item): boolean {
    return this.items.has(item);
  }

  public add(item: Item): void {
    this.items.add(item);
    this.filled.publish(true);
  }

  public delete(item: Item): void {
    this.items.delete(item);
    this.filled.publish(this.items.size > 0);
  }

  public [Symbol.iterator](): Iterator<Item> {
    return this.items.values();
  }

  public async *watchFilled({
    signal,
  }: WatchFilledOptions): AsyncGenerator<boolean> {
    for await (const { value } of this.filled.changes({ after: 0, signal })) {
      yield value;
    }
  }
}
