import { expect, it } from "vitest";

import { folderOf, ownNameOf, rangeText } from "~/features/tools/lib/tool-text";

it("splits the name of a tool into its folder and its own name, and tells a tool in no folder", () => {
  expect(folderOf("videos/search")).toBe("videos");
  expect(folderOf("videos/public/search")).toBe("videos/public");
  expect(folderOf("search")).toBeNull();
  expect(ownNameOf("videos/public/search")).toBe("search");
  expect(ownNameOf("search")).toBe("search");
});

it("says the limits of a number, whichever are there", () => {
  expect(rangeText({ min: 1, max: 100 })).toBe("From 1 to 100");
  expect(rangeText({ min: 0, max: null })).toBe("At least 0");
  expect(rangeText({ min: null, max: 9 })).toBe("At most 9");
  expect(rangeText({ min: null, max: null })).toBeNull();
});
