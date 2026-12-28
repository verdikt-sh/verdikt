import { setTimeout as pause } from "node:timers/promises";

import type { CommandOutput } from "@repo/host/command/command-plan";

const READ_AGAIN_MS = 2000;

export type Change = AsyncIterable<unknown>;

export interface FollowInput {
  readonly changes: readonly Change[];
  readonly read: () => Promise<CommandOutput>;
  readonly againMs?: number;
}

interface Moved {
  readonly iterator: AsyncIterator<unknown>;
  readonly done: boolean;
}

async function movedWithin(
  next: ReadonlyMap<
    AsyncIterator<unknown>,
    Promise<IteratorResult<unknown, unknown>>
  >,
  againMs: number,
): Promise<Moved | null> {
  const waiting = new AbortController();
  try {
    return await Promise.race([
      pause(againMs, null, { signal: waiting.signal }).catch(() => null),
      ...[...next].map(async ([iterator, result]) => ({
        iterator,
        done: (await result).done === true,
      })),
    ]);
  } finally {
    waiting.abort();
  }
}

export async function* merged<Item>(
  sources: readonly AsyncIterable<Item>[],
): AsyncGenerator<Item> {
  const next = new Map(
    sources.map((source) => {
      const iterator = source[Symbol.asyncIterator]();
      return [iterator, iterator.next()] as const;
    }),
  );
  try {
    while (next.size > 0) {
      const { iterator, result } = await Promise.race(
        [...next].map(async ([one, coming]) => ({
          iterator: one,
          result: await coming,
        })),
      );
      if (result.done === true) {
        next.delete(iterator);
      } else {
        next.set(iterator, iterator.next());
        yield result.value;
      }
    }
  } finally {
    await Promise.all(
      [...next.keys()].map(async (iterator) => {
        await iterator.return?.().catch(() => null);
      }),
    );
  }
}

export async function* afterEachChange({
  changes,
  read,
  againMs = READ_AGAIN_MS,
}: FollowInput): AsyncGenerator<CommandOutput> {
  const iterators = changes.map((change) => change[Symbol.asyncIterator]());
  const next = new Map(
    iterators.map((iterator) => [iterator, iterator.next()] as const),
  );
  let shown: string | null = null;
  try {
    for (;;) {
      const output = await read();
      const seen = JSON.stringify(output.data);
      if (seen !== shown) {
        shown = seen;
        yield output;
      }
      if (next.size === 0) {
        return;
      }
      const moved = await movedWithin(next, againMs);
      if (moved?.done === true) {
        next.delete(moved.iterator);
      } else if (moved !== null) {
        next.set(moved.iterator, moved.iterator.next());
      }
    }
  } finally {
    await Promise.all(
      [...next.keys()].map(async (iterator) => {
        await iterator.return?.().catch(() => null);
      }),
    );
  }
}
