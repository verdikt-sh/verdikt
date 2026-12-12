import { expect, it } from "vitest";

import { withNewest } from "~/features/reader/lib/newest-kept";

it("keeps the newest entries, one set again counting as new, and leaves the map it was given alone", () => {
  const entries = new Map([
    ["a", 1],
    ["b", 2],
  ]);

  const again = withNewest(entries, { key: "a", value: 3, kept: 2 });
  const newest = withNewest(again, { key: "c", value: 4, kept: 2 });

  expect([...newest]).toEqual([
    ["a", 3],
    ["c", 4],
  ]);
  expect(entries.get("a")).toBe(1);
});
