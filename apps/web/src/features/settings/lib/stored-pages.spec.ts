import type { StoredItemsPage } from "@repo/sdk";
import { expect, it } from "vitest";

import { storedItem } from "~/__tests__/device-storage";
import {
  changedPages,
  itemsBetween,
  rowKeyOf,
  rowsOf,
} from "~/features/settings/lib/stored-pages";

const WHOLE: Omit<StoredItemsPage, "items" | "next"> = {
  groups: [
    { key: "a", name: "A", bytes: 30, count: 2 },
    { key: "b", name: "B", bytes: 5, count: 1 },
  ],
  total: { bytes: 35, count: 3 },
  unread: [],
};

function item(id: string, bytes: number) {
  return storedItem({ id, bytes });
}

const PAGES: StoredItemsPage[] = [
  { ...WHOLE, items: [item("1", 20)], next: "1:1" },
  { ...WHOLE, items: [item("2", 10), item("3", 5)], next: null },
];

it("puts each group above its items, across pages", () => {
  expect(rowsOf({ pages: PAGES, hasMore: false }).map(rowKeyOf)).toEqual([
    "group:a",
    "conversations:1",
    "conversations:2",
    "group:b",
    "conversations:3",
  ]);
});

it("asks for more only while the host has more", () => {
  const [first] = PAGES;

  expect(
    rowsOf({ pages: first === undefined ? [] : [first], hasMore: true }).map(
      rowKeyOf,
    ),
  ).toEqual(["group:a", "conversations:1", "more"]);
});

it("takes what leaves out of its group and of the total", () => {
  const changed = changedPages(PAGES, (one) => (one.id === "2" ? null : one));

  expect(changed[0]?.groups.map(({ bytes, count }) => [bytes, count])).toEqual([
    [20, 1],
    [5, 1],
  ]);
  expect(changed[0]?.total).toEqual({ bytes: 25, count: 2 });
  expect(rowsOf({ pages: changed, hasMore: false }).map(rowKeyOf)).toEqual([
    "group:a",
    "conversations:1",
    "group:b",
    "conversations:3",
  ]);
});

it("drops the title of a group that is left empty", () => {
  const changed = changedPages(PAGES, (one) => (one.id === "3" ? null : one));

  expect(rowsOf({ pages: changed, hasMore: false }).map(rowKeyOf)).toEqual([
    "group:a",
    "conversations:1",
    "conversations:2",
  ]);
});

it("takes every item between two, whichever comes first", () => {
  const rows = rowsOf({ pages: PAGES, hasMore: false });
  const items = PAGES.flatMap((page) => page.items);
  const [first, , last] = items;
  if (first === undefined || last === undefined) {
    throw new Error("three items are needed");
  }

  expect(itemsBetween(rows, { from: "conversations:1", to: last })).toEqual(
    items,
  );
  expect(itemsBetween(rows, { from: "conversations:3", to: first })).toEqual(
    items,
  );
  expect(itemsBetween(rows, { from: "gone", to: last })).toEqual([last]);
  expect(itemsBetween(rows, { from: null, to: last })).toEqual([last]);
});
