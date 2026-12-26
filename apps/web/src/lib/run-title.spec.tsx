import { expect, it } from "vitest";

import { flowRunSuffix, runTitlesOf } from "~/lib/run-title";

const SHIP = { flowName: "ship", numbered: true };

const step = (runId: string | null) => ({
  sub: runId === null ? null : { runId },
});

it("titles a run by its number, and by its flow when the task runs several", () => {
  const ship = [
    { ...SHIP, runId: "a", number: 1 },
    { ...SHIP, runId: "b", number: 2 },
  ];

  expect([...runTitlesOf(ship).values()]).toEqual(["Run 1", "Run 2"]);
  expect([
    ...runTitlesOf([
      ...ship,
      { flowName: "review", runId: "c", number: 1 },
    ]).values(),
  ]).toEqual(["Run 1 of /ship", "Run 2 of /ship", "Run 1 of /review"]);
});

it("tells which run of the task a step belongs to, the one of its sub-flow's parent included, and nothing when the flow ran once", () => {
  const runs = [
    { ...SHIP, runId: "a", number: 1, steps: [step(null)] },
    { ...SHIP, runId: "b", number: 2, steps: [step("child")] },
    {
      flowName: "review",
      numbered: false,
      runId: "c",
      number: 1,
      steps: [step(null)],
    },
  ];

  expect(flowRunSuffix(runs, "b")).toBe("run 2");
  expect(flowRunSuffix(runs, "child")).toBe("run 2");
  expect(flowRunSuffix(runs, "c")).toBeNull();
  expect(flowRunSuffix(runs, "unknown")).toBeNull();
});
