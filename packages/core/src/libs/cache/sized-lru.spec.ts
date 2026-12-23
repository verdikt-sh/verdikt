import { SizedLru } from "@repo/core/libs/cache/sized-lru";
import { describe, expect, it } from "vitest";

describe("SizedLru", () => {
  it("lets the least recently used keys go once it holds more than its capacity", () => {
    const lru = new SizedLru(100);
    lru.add("a", 40);
    lru.add("b", 40);
    lru.touch("a");

    expect(lru.add("c", 40)).toEqual(["b"]);
    expect([lru.has("a"), lru.has("b"), lru.has("c")]).toEqual([
      true,
      false,
      true,
    ]);
    expect(lru.held).toBe(80);
  });

  it("counts a key added twice once, and frees the room of a deleted key", () => {
    const lru = new SizedLru(100);
    lru.add("a", 60);
    lru.add("a", 60);

    expect(lru.held).toBe(60);
    expect(lru.delete("a")).toBe(true);
    expect(lru.delete("a")).toBe(false);
    expect(lru.held).toBe(0);
    expect(lru.touch("a")).toBe(false);
  });

  it("never lets go of the key it is adding", () => {
    const lru = new SizedLru(10);
    lru.add("a", 5);

    expect(lru.add("b", 20)).toEqual(["a"]);
    expect(lru.has("b")).toBe(true);
  });

  it("keeps every key while it holds exactly its capacity, and says a key it holds was touched", () => {
    const lru = new SizedLru(100);
    lru.add("a", 60);

    expect(lru.add("b", 40)).toEqual([]);
    expect(lru.held).toBe(100);
    expect(lru.touch("a")).toBe(true);
    expect(lru.add("c", 1)).toEqual(["b"]);
  });
});
