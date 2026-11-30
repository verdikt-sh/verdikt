import { expect, it } from "vitest";

import { bootChecks, bootFailures } from "./boot-verdict.js";

const LIMITS = { budgetMs: 150, medianCeilingMs: 250 };

it("passes a loaded machine whose fastest warm starts hold the budget", () => {
  expect(
    bootFailures(
      { coldMs: 210, warmMs: [195, 104, 201, 136, 199, 188] },
      LIMITS,
    ),
  ).toEqual([]);
});

it("passes a second fastest warm start that sits on the budget", () => {
  expect(
    bootFailures(
      { coldMs: 300, warmMs: [150, 90, 250, 250, 250, 250] },
      LIMITS,
    ),
  ).toEqual([]);
});

it("names the second fastest warm start when it exceeds the budget", () => {
  expect(
    bootFailures(
      { coldMs: 160, warmMs: [151.2, 149, 152, 153, 154, 155] },
      LIMITS,
    ),
  ).toEqual(["second fastest warm start 151.2 ms exceeds the budget 150 ms"]);
});

it("names the warm median when it exceeds its ceiling", () => {
  expect(
    bootFailures(
      { coldMs: 160, warmMs: [100, 110, 240, 250.4, 260, 270] },
      LIMITS,
    ),
  ).toEqual(["warm median 250.4 ms exceeds its ceiling 250 ms"]);
});

it("names the cold start, not the warm median, when only the cold start is slow", () => {
  expect(
    bootFailures(
      { coldMs: 300.5, warmMs: [100, 101, 102, 103, 104, 105] },
      LIMITS,
    ),
  ).toEqual(["cold start 300.5 ms exceeds twice the budget, 300 ms"]);
});

it("names every number that failed", () => {
  expect(
    bootFailures(
      { coldMs: 400, warmMs: [300, 300, 300, 300, 300, 300] },
      LIMITS,
    ),
  ).toHaveLength(3);
});

it("fails a run with fewer than two warm starts", () => {
  expect(bootFailures({ coldMs: 100, warmMs: [100] }, LIMITS)).toEqual([
    "second fastest warm start Infinity ms exceeds the budget 150 ms",
  ]);
});

it("gives every check with its limit, passed or not", () => {
  expect(
    bootChecks({ coldMs: 210, warmMs: [195, 104, 201, 136, 199, 188] }, LIMITS),
  ).toEqual([
    {
      name: "second fastest warm start",
      value: 136,
      limit: 150,
      limitName: "the budget",
    },
    { name: "warm median", value: 195, limit: 250, limitName: "its ceiling" },
    {
      name: "cold start",
      value: 210,
      limit: 300,
      limitName: "twice the budget,",
    },
  ]);
});
