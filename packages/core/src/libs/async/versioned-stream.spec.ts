import { getEventListeners } from "node:events";

import {
  type VersionedChange,
  VersionedStream,
} from "@repo/core/libs/async/versioned-stream";
import { describe, expect, it } from "vitest";

function sameText(shown: string, value: string): boolean {
  return shown === value;
}

function readerOf<T>(
  stream: VersionedStream<T>,
  options: { after: number; signal: AbortSignal },
): AsyncIterator<VersionedChange<T>> {
  return stream.changes(options)[Symbol.asyncIterator]();
}

async function take<T>(
  changes: AsyncIterator<VersionedChange<T>>,
): Promise<VersionedChange<T>> {
  const { done, value } = await changes.next();
  if (done === true) {
    throw new Error("the stream ended");
  }
  return value;
}

describe("VersionedStream", () => {
  it("knows nothing before a first value", () => {
    const stream = new VersionedStream({ same: sameText });

    expect(stream.latest).toBeNull();
  });

  it("gives each new value a version above 0, above every version given before by any stream", () => {
    const documents = new VersionedStream({ same: sameText });
    const files = new VersionedStream({ same: sameText });

    documents.publish("plan.md");
    const first = documents.latest?.next ?? 0;
    files.publish("a.ts");
    const second = files.latest?.next ?? 0;
    documents.publish("review.md");

    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    expect(documents.latest).toEqual({
      value: "review.md",
      next: expect.any(Number),
    });
    expect(documents.latest?.next).toBeGreaterThan(second);
  });

  it("keeps the version of a value the same as the one shown", () => {
    const stream = new VersionedStream({ same: sameText });
    stream.publish("plan.md");
    const shown = stream.latest;

    expect(stream.publish("plan.md")).toBe(false);
    expect(stream.latest).toEqual(shown);
  });

  it("sends the latest value to a reader whose cursor is behind, then each new one", async () => {
    const stream = new VersionedStream({ same: sameText });
    const controller = new AbortController();
    stream.publish("plan.md");
    const changes = readerOf(stream, { after: 0, signal: controller.signal });

    const first = await take(changes);
    const waiting = take(changes);
    stream.publish("review.md");
    const second = await waiting;
    controller.abort();

    expect(first.value).toBe("plan.md");
    expect(second).toEqual({ value: "review.md", next: stream.latest?.next });
  });

  it("sends nothing to a reader already at the latest version until a new value comes", async () => {
    const stream = new VersionedStream({ same: sameText });
    const controller = new AbortController();
    stream.publish("plan.md");
    const changes = readerOf(stream, {
      after: stream.latest?.next ?? 0,
      signal: controller.signal,
    });

    const waiting = take(changes);
    stream.publish("plan.md");
    stream.publish("review.md");

    expect((await waiting).value).toBe("review.md");
    controller.abort();
  });

  it("ends a reader as soon as its signal aborts, and at once when it already had", async () => {
    const stream = new VersionedStream({ same: sameText });
    const controller = new AbortController();
    const changes = readerOf(stream, { after: 0, signal: controller.signal });

    const waiting = changes.next();
    controller.abort();

    await expect(waiting).resolves.toEqual({ done: true, value: undefined });
    await expect(
      readerOf(stream, { after: 0, signal: controller.signal }).next(),
    ).resolves.toEqual({ done: true, value: undefined });
  });

  it("keeps no listener on the signal of a reader that is not waiting", async () => {
    const stream = new VersionedStream({ same: sameText });
    const { signal } = new AbortController();
    stream.publish("plan.md");
    const changes = readerOf(stream, { after: 0, signal });

    await take(changes);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
    const waiting = take(changes);
    expect(getEventListeners(signal, "abort")).toHaveLength(1);
    stream.publish("review.md");
    await waiting;

    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });

  it("sends a value published while the reader works on the one before", async () => {
    const stream = new VersionedStream({ same: sameText });
    const { signal } = new AbortController();
    stream.publish("plan.md");
    const changes = readerOf(stream, { after: 0, signal });

    await take(changes);
    stream.publish("review.md");

    expect((await take(changes)).value).toBe("review.md");
  });

  it("forgets its value, and gives a new version to the same value published again", () => {
    const stream = new VersionedStream({ same: sameText });
    stream.publish("plan.md");
    const before = stream.latest?.next ?? 0;

    stream.forget();
    expect(stream.latest).toBeNull();
    stream.publish("plan.md");

    expect(stream.latest?.next).toBeGreaterThan(before);
  });

  it("says whether a value was new", () => {
    const stream = new VersionedStream({ same: sameText });

    expect(stream.publish("plan.md")).toBe(true);
    expect(stream.publish("plan.md")).toBe(false);
    expect(stream.publish("review.md")).toBe(true);
  });

  it("wakes every reader at each new value, without a signal, and skips to the latest when several came", async () => {
    const stream = new VersionedStream({ same: sameText });
    const readers = [0, 0].map((after) =>
      stream.changes({ after })[Symbol.asyncIterator](),
    );
    const next = async (): Promise<string[]> =>
      Promise.all(readers.map(async (reader) => (await take(reader)).value));

    const first = next();
    stream.publish("a");
    await expect(first).resolves.toEqual(["a", "a"]);
    const second = next();
    await new Promise(setImmediate);
    stream.publish("b");
    await expect(second).resolves.toEqual(["b", "b"]);
    stream.publish("c");
    stream.forget();
    stream.publish("d");
    await expect(next()).resolves.toEqual(["d", "d"]);
  });
});
