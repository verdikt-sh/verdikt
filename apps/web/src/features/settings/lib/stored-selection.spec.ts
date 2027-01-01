import { expect, it } from "vitest";

import { storedItem } from "~/__tests__/device-storage";
import {
  ALL_PICKED,
  allPickedState,
  NOTHING_PICKED,
  pickedItems,
  withPicked,
} from "~/features/settings/lib/stored-selection";

const ONE = storedItem({ id: "one" });
const TWO = storedItem({ id: "two" });
const LISTED = { items: [ONE, TWO], total: 2, hasMore: false };

it("keeps what was picked out of a list that is not read to its end", () => {
  const picked = withPicked(NOTHING_PICKED, { items: [ONE], picked: true });
  expect(
    pickedItems(picked, { items: [TWO], total: 900, hasMore: true }),
  ).toEqual([ONE]);
});

it("forgets what the list no longer holds, and follows what changed", () => {
  const picked = withPicked(NOTHING_PICKED, {
    items: [ONE, TWO],
    picked: true,
  });
  const kept = { ...TWO, isKept: true };
  expect(
    pickedItems(picked, { items: [kept], total: 1, hasMore: false }),
  ).toEqual([kept]);
});

it("takes everything but what was left out", () => {
  const picked = withPicked(ALL_PICKED, { items: [ONE], picked: false });
  expect(pickedItems(picked, LISTED)).toEqual([TWO]);
  expect(allPickedState(picked, LISTED)).toBe("indeterminate");
});

it("says whether nothing, some or all of the list is picked", () => {
  const both = withPicked(NOTHING_PICKED, { items: [ONE, TWO], picked: true });
  const nothing = { items: [], total: 0, hasMore: false };
  expect(allPickedState(NOTHING_PICKED, LISTED)).toBe(false);
  expect(allPickedState(both, LISTED)).toBe(true);
  expect(allPickedState(ALL_PICKED, LISTED)).toBe(true);
  expect(allPickedState(ALL_PICKED, nothing)).toBe(false);
});
