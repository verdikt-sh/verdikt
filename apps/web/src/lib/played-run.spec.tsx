import { expect, it } from "vitest";

import { playedRunsOf } from "~/lib/played-run";

const RUNS = [
  { runId: "one", flowName: "ship", number: 1 },
  { runId: "two", flowName: "ship", number: 2 },
];

it("lists each run after what it was before its restarts", () => {
  const code = { branch: "demo/ship", source: "checkpoint" as const };

  expect(
    playedRunsOf(RUNS, [
      { ...code, runId: "one", beforeRestart: null },
      { ...code, runId: "two", beforeRestart: 1 },
      { ...code, runId: "two", beforeRestart: 2 },
      { ...code, runId: "two", beforeRestart: null },
    ]).map(({ key, title }) => [key, title]),
  ).toEqual([
    ["one", "Run 1"],
    ["two#1", "Run 2, before restart 1"],
    ["two#2", "Run 2, before restart 2"],
    ["two", "Run 2"],
  ]);
});

it("lists the runs before anything was read of their code", () => {
  expect(playedRunsOf(RUNS, []).map(({ title }) => title)).toEqual([
    "Run 1",
    "Run 2",
  ]);
});
