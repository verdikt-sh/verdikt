import {
  currentIn,
  isPast,
  runState,
  type RunStanding,
} from "@repo/host/command/run-state";
import type { StepWithRuns } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const RUNNING = {
  status: "running",
  stop: null,
  paused: false,
  isHeld: false,
} satisfies RunStanding;

type Played = readonly [seq: number, round: number, status: string];

function step(id: string, plays: readonly Played[]): StepWithRuns {
  return Object.assign(Object.create(null), {
    id,
    stepRuns: plays.map(([seq, round, status]) => ({ seq, round, status })),
  });
}

describe("the state of a run in words", () => {
  it.each<[RunStanding, string]>([
    [RUNNING, "running"],
    [{ ...RUNNING, paused: true }, "paused"],
    [{ ...RUNNING, status: "suspended" }, "needs you"],
    [{ ...RUNNING, status: "waiting" }, "needs you"],
    [{ ...RUNNING, isHeld: true }, "needs you"],
    [{ ...RUNNING, status: "failed", stop: { kind: "failed" } }, "failed"],
    [{ ...RUNNING, stop: { kind: "needs", steps: ["build"] } }, "needs you"],
  ])("%j is %s", (standing, word) => {
    expect(runState(standing)).toBe(word);
  });
});

describe("where a run stands", () => {
  const steps = [
    step("build", [
      [0, 0, "success"],
      [2, 1, "success"],
    ]),
    step("check", [
      [1, 0, "failed"],
      [3, 1, "failed"],
    ]),
  ];

  it("is the latest step played", () => {
    expect(currentIn(steps)?.stepRun.seq).toBe(3);
    expect(isPast(steps, 3)).toBe(false);
  });

  it("is past the steps and the rounds before it", () => {
    expect([0, 1, 2].map((seq) => isPast(steps, seq))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("is a step that waits, whatever was played after it", () => {
    const waits = [
      step("lane", [[0, 0, "waiting"]]),
      step("late", [[1, 0, "success"]]),
    ];
    expect(currentIn(waits)?.stepRun.seq).toBe(0);
    expect(isPast(waits, 0)).toBe(false);
  });
});
