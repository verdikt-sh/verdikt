import { expect, it } from "vitest";

import { largestFirst } from "~/features/insights/lib/largest-first";

const bars = (...sizes: number[]) =>
  sizes.map((bytes) => ({
    key: String(bytes),
    name: `Of ${String(bytes)}`,
    bytes,
  }));

const shown = (...asked: Parameters<typeof largestFirst>) =>
  largestFirst(...asked).map(({ name, bytes }) => [name, bytes]);

it("sorts the largest first, without what holds nothing", () => {
  expect(shown(bars(1, 0, 3), 5)).toEqual([
    ["Of 3", 3],
    ["Of 1", 1],
  ]);
});

it("adds up what does not fit in one last line", () => {
  expect(shown(bars(1, 2, 3, 4), 2)).toEqual([
    ["Of 4", 4],
    ["Of 3", 3],
    ["2 others", 3],
  ]);
});

it("names the last one rather than call it one other", () => {
  expect(shown(bars(1, 2, 3), 2)).toEqual([
    ["Of 3", 3],
    ["Of 2", 2],
    ["Of 1", 1],
  ]);
});
