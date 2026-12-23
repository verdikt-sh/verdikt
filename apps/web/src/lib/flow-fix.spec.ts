import { expect, it } from "vitest";

import { fixRequestOf } from "~/lib/flow-fix";

it("asks for the fix of an error with its file and line", () => {
  expect(
    fixRequestOf({
      reason: "Unknown key `name`.",
      files: ["ship.yaml"],
      place: { line: 1, column: null, excerpt: [] },
    }),
  ).toBe("Fix this error: Unknown key `name`.\nIt is in ship.yaml, line 1.");
});

it("names every file of an error that has no line", () => {
  expect(
    fixRequestOf({
      reason: "Two files are named `ship`.",
      files: ["ship.yaml", "ship.yml"],
      place: null,
    }),
  ).toBe(
    "Fix this error: Two files are named `ship`.\nIt is in ship.yaml, ship.yml.",
  );
});
