import { LruMap } from "@repo/core/libs/cache/lru-map";
import { describe, expect, it } from "vitest";

describe("LruMap", () => {
  it("drops the values used the longest ago once over its capacity", () => {
    const map = new LruMap<string>(4);
    map.set("a", { value: "one", size: 2 });
    map.set("b", { value: "two", size: 2 });
    expect(map.get("a")).toBe("one");

    map.set("c", { value: "three", size: 1 });

    expect(map.get("b")).toBeNull();
    expect(map.get("a")).toBe("one");
    expect(map.get("c")).toBe("three");
  });

  it("forgets a value it is told to, and gives its room back", () => {
    const map = new LruMap<string>(2);
    map.set("a", { value: "one", size: 1 });
    map.set("b", { value: "two", size: 1 });

    map.delete("b");
    map.set("c", { value: "three", size: 1 });

    expect(map.get("b")).toBeNull();
    expect(map.get("a")).toBe("one");
    expect(map.get("c")).toBe("three");
  });
});
