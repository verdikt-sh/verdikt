import { LIST_PARAMETERS, readList } from "@repo/core/libs/async/read-list";
import { describe, expect, it } from "vitest";

describe("readList", () => {
  it("asks once for a whole list, each item once", async () => {
    const asked: number[][] = [];

    const rows = await readList([3, 1, 3, 2], (items) => {
      asked.push(items);
      return Promise.resolve(items.map((item) => item * 10));
    });

    expect(asked).toEqual([[3, 1, 2]]);
    expect(rows).toEqual([30, 10, 20]);
  });

  it("asks nothing for an empty list", async () => {
    const asked: number[][] = [];

    const rows = await readList<number, number>([], (items) => {
      asked.push(items);
      return Promise.resolve(items);
    });

    expect(asked).toEqual([]);
    expect(rows).toEqual([]);
  });

  it("cuts a list longer than one statement takes, and keeps its order", async () => {
    const items = Array.from(
      { length: LIST_PARAMETERS * 2 + 1 },
      (_, index) => index,
    );
    const sizes: number[] = [];

    const rows = await readList(items, (batch) => {
      sizes.push(batch.length);
      return Promise.resolve(batch);
    });

    expect(sizes).toEqual([LIST_PARAMETERS, LIST_PARAMETERS, 1]);
    expect(rows).toEqual(items);
  });
});
