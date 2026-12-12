import { expect, it } from "vitest";

import { niceScale } from "~/features/insights/lib/nice-scale";

it.each([
  [0, [1, 0]],
  [3, [3, 2, 1, 0]],
  [5, [6, 4, 2, 0]],
  [31, [40, 30, 20, 10, 0]],
  [119, [150, 100, 50, 0]],
  [350, [400, 300, 200, 100, 0]],
])("scales up to %i with round figures", (most, ticks) => {
  expect(niceScale(most)).toEqual({ top: ticks[0], ticks });
});
