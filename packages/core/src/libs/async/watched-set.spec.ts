import { WatchedSet } from "@repo/core/libs/async/watched-set";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("WatchedSet", () => {
  let left: AbortController;

  beforeEach(() => {
    left = new AbortController();
  });

  afterEach(() => {
    left.abort();
  });

  it("holds each item once, until it is deleted", () => {
    const set = new WatchedSet<string>();
    set.add("a");
    set.add("a");
    set.add("b");

    expect([...set]).toEqual(["a", "b"]);
    set.delete("a");
    set.delete("a");

    expect(set.size).toBe(1);
  });

  it("tells whether it holds anything, first as it is, then only when that changes", async () => {
    const set = new WatchedSet<string>();
    const told: boolean[] = [];
    const watching = (async () => {
      for await (const isFilled of set.watchFilled({ signal: left.signal })) {
        told.push(isFilled);
      }
    })();
    await vi.waitFor(() => expect(told).toEqual([false]));

    set.add("a");
    await vi.waitFor(() => expect(told).toEqual([false, true]));
    set.add("b");
    set.delete("a");
    set.delete("b");
    await vi.waitFor(() => expect(told).toEqual([false, true, false]));
    left.abort();

    await expect(watching).resolves.toBeUndefined();
  });
});
