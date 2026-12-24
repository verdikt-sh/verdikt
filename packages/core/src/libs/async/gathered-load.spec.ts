import { GatheredLoad } from "@repo/core/libs/async/gathered-load";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("GatheredLoad", () => {
  const loadAll =
    vi.fn<(keys: readonly string[]) => Promise<ReadonlyMap<string, string>>>();
  let gathered: GatheredLoad<string>;

  beforeEach(() => {
    loadAll.mockReset();
    loadAll.mockImplementation((keys) =>
      Promise.resolve(new Map(keys.map((key) => [key, key.toUpperCase()]))),
    );
    gathered = new GatheredLoad(loadAll);
  });

  it("loads in one go what is asked at the same time, each key once", async () => {
    await expect(
      Promise.all(["a", "b", "a"].map((key) => gathered.load(key))),
    ).resolves.toEqual(["A", "B", "A"]);
    expect(loadAll.mock.calls).toEqual([[["a", "b"]]]);
  });

  it("joins a load that is under way, and loads again once it is over", async () => {
    const held = Promise.withResolvers<ReadonlyMap<string, string>>();
    loadAll.mockReturnValueOnce(held.promise);
    const first = gathered.load("a");
    await vi.waitFor(() => {
      expect(loadAll).toHaveBeenCalledOnce();
    });
    const second = gathered.load("a");
    held.resolve(new Map([["a", "held"]]));

    await expect(Promise.all([first, second])).resolves.toEqual([
      "held",
      "held",
    ]);
    await expect(gathered.load("a")).resolves.toBe("A");
  });

  it("answers nothing for a key the load did not find", async () => {
    loadAll.mockResolvedValueOnce(new Map());

    await expect(gathered.load("a")).resolves.toBeNull();
  });

  it("tells every asker the load failed, then loads again", async () => {
    loadAll.mockRejectedValueOnce(new Error("gone"));

    const asked = await Promise.allSettled([
      gathered.load("a"),
      gathered.load("b"),
    ]);
    expect(asked.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    await expect(gathered.load("a")).resolves.toBe("A");
  });
});
