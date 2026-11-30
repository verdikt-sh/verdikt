import { expect, it } from "vitest";

import { bootFigures, brokenFigures } from "./boot-figures.js";

it("gives the second fastest warm start, the warm median and the cold start", () => {
  expect(
    bootFigures({ coldMs: 210, warmMs: [195, 104, 201, 136, 199, 188] }),
  ).toEqual([
    { name: "second fastest warm start", value: 136 },
    { name: "warm median", value: 195 },
    { name: "cold start", value: 210 },
  ]);
});

it("finds nothing broken in a slow but real measure", () => {
  expect(
    brokenFigures(
      bootFigures({ coldMs: 4000, warmMs: [3000, 3100, 3200, 3300] }),
    ),
  ).toEqual([]);
});

it("names a run with fewer than two warm starts as broken", () => {
  expect(brokenFigures(bootFigures({ coldMs: 100, warmMs: [100] }))).toEqual([
    "second fastest warm start measured NaN ms",
  ]);
});

it("names a run with no warm start and no cold start as broken", () => {
  expect(brokenFigures(bootFigures({ coldMs: 0, warmMs: [] }))).toEqual([
    "second fastest warm start measured NaN ms",
    "warm median measured NaN ms",
    "cold start measured 0 ms",
  ]);
});
