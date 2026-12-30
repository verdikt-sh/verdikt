import { Wake } from "@repo/core/libs/async/wake";

export interface VersionedChange<T> {
  value: T;
  next: number;
}

export interface VersionedChangesOptions {
  after: number;
  signal?: AbortSignal | undefined;
}

export interface VersionedStreamOptions<T> {
  same: (shown: T, value: T) => boolean;
}

interface Shown<T> {
  value: T;
  version: number;
}

export function leftOf(signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted === true) {
      resolve();
    }
    signal?.addEventListener(
      "abort",
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

export class VersionedStream<T> {
  private static versions = 0;
  private shown: Shown<T> | null = null;
  private readonly wake = new Wake();

  public constructor(private readonly options: VersionedStreamOptions<T>) {}

  public get latest(): VersionedChange<T> | null {
    return this.shown === null
      ? null
      : { value: this.shown.value, next: this.shown.version };
  }

  public publish(value: T): boolean {
    if (this.shown !== null && this.options.same(this.shown.value, value)) {
      return false;
    }
    VersionedStream.versions += 1;
    this.shown = { value, version: VersionedStream.versions };
    this.wake.ring();
    return true;
  }

  public forget(): void {
    this.shown = null;
  }

  public async *changes({
    after,
    signal,
  }: VersionedChangesOptions): AsyncGenerator<VersionedChange<T>> {
    let cursor = after;
    for (;;) {
      const rung = this.wake.count;
      const shown = this.shown;
      if (shown !== null && shown.version !== cursor) {
        cursor = shown.version;
        yield { value: shown.value, next: cursor };
      }
      await this.wake.next({ after: rung, signal });
      if (signal?.aborted === true) {
        return;
      }
    }
  }
}
