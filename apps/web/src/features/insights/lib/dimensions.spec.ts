import { expect, it } from "vitest";

import { levelsOf, toggledFilter } from "~/features/insights/lib/dimensions";

it("always goes down to the task, then its sessions and steps", () => {
  expect(levelsOf({ by: "flow", thenBy: "step" })).toEqual([
    "flow",
    "step",
    "task",
    "work",
  ]);
  expect(levelsOf({ by: "task", thenBy: null })).toEqual(["task", "work"]);
  expect(levelsOf({ by: "session", thenBy: null })).toEqual(["session"]);
});

it("filters on what has no value, and drops a filter left empty", () => {
  const one = toggledFilter([], { by: "flow", key: null });
  expect(one).toEqual([{ by: "flow", in: [null] }]);
  expect(toggledFilter(one, { by: "flow", key: "ship" })).toEqual([
    { by: "flow", in: [null, "ship"] },
  ]);
  expect(toggledFilter(one, { by: "flow", key: null })).toEqual([]);
});
