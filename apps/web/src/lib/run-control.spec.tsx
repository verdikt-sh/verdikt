import type { FlowRun } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  againOffered,
  pauseOffered,
  playedSteps,
  restartOffered,
  restartPlan,
  resumeOffered,
  retryOffered,
  skipOffered,
  stepName,
  stopOffered,
} from "~/lib/run-control";

const PARENT: FlowRun["parent"] = {
  runId: "run-0",
  seq: 0,
  flowName: "ship",
  stepId: "final",
  stepIndex: 1,
  stepCount: 2,
};

function flowRun(overrides: Partial<FlowRun> = {}): FlowRun {
  return {
    runId: "run-1",
    source: null,
    status: "waiting",
    flowName: "ship",
    steps: [
      {
        kind: "skill",
        id: "plan",
        skill: "plan",
        version: null,
        args: "the bug",
        prompt: "/plan the bug",
        transition: "waits",
        status: "success",
        round: 0,
      },
      {
        kind: "script",
        id: "tests",
        path: "scripts/check.sh",
        transition: "goes-on",
        outputs: {},
        status: "failed",
        round: 0,
      },
      {
        kind: "skill",
        id: "review",
        skill: "review",
        version: null,
        args: null,
        prompt: "/review",
        transition: "waits",
        status: null,
        round: 0,
      },
    ],
    seq: 1,
    stepIndex: 1,
    round: 0,
    missing: [],
    continues: false,
    skipTo: [],
    reruns: [],
    stop: null,
    conflict: null,
    suspension: null,
    answer: null,
    paused: false,
    done: false,
    upcoming: null,
    next: null,
    parent: null,
    ...overrides,
  };
}

function interruptedRun(status: "interrupted" | "success"): FlowRun {
  const run = flowRun({ status: "interrupted" });
  return {
    ...run,
    steps: run.steps.map((step, index) =>
      index === run.stepIndex ? { ...step, status } : step,
    ),
  };
}

function childRun(status: FlowRun["status"]): FlowRun {
  return flowRun({ status, parent: PARENT });
}

describe("the controls of a run", () => {
  it("names a skill step by its skill, though its flow gives it an id, and a script by its id", () => {
    const { steps } = flowRun();

    expect(
      steps.map((step) =>
        stepName(step.kind === "skill" ? { ...step, id: "draft" } : step),
      ),
    ).toEqual(["plan", "tests", "review"]);
  });

  it("runs again a run that is over, but never a child run: its parent's flow: step runs it again", () => {
    expect(againOffered(flowRun({ status: "success" }))).toBe(true);
    expect(againOffered(flowRun())).toBe(false);
    const child = flowRun({
      status: "success",
      parent: PARENT,
    });
    expect(againOffered(child)).toBe(false);
  });

  it("retries and skips a failed or interrupted step, and only skips one that needs a skipped step", () => {
    expect(retryOffered(flowRun({ stop: { kind: "failed" } }))).toBe(true);
    expect(retryOffered(interruptedRun("interrupted"))).toBe(true);
    expect(retryOffered(interruptedRun("success"))).toBe(false);
    expect(
      retryOffered({ ...interruptedRun("interrupted"), skipTo: null }),
    ).toBe(false);
    expect(retryOffered(flowRun())).toBe(false);
    const needs = flowRun({ stop: { kind: "needs", steps: ["tests"] } });
    expect(retryOffered(needs)).toBe(false);
    expect(skipOffered(needs)).toBe(true);
    expect(skipOffered(flowRun({ stop: { kind: "failed" } }))).toBe(true);
    expect(skipOffered(flowRun())).toBe(false);
  });

  it("does not skip a merge with a conflict left to resolve, whatever stopped it, and still retries it", () => {
    const conflict = { seq: 4, lane: "docs", leavable: true };
    for (const stopped of [
      { ...interruptedRun("interrupted"), conflict, skipTo: null },
      flowRun({ status: "waiting", stop: { kind: "failed" }, conflict }),
    ]) {
      expect(skipOffered(stopped)).toBe(false);
      expect(retryOffered(stopped)).toBe(true);
      expect(pauseOffered(stopped)).toBe(false);
      expect(stopOffered(stopped)).toBe(true);
    }
  });

  it("pauses a run that has not ended, resumes a paused one, and stops any run not over", () => {
    expect(pauseOffered(flowRun({ status: "running" }))).toBe(true);
    expect(pauseOffered(flowRun({ paused: true }))).toBe(false);
    expect(pauseOffered(flowRun({ status: "success" }))).toBe(false);
    expect(
      pauseOffered(flowRun({ status: "waiting", stop: { kind: "failed" } })),
    ).toBe(false);
    expect(pauseOffered(flowRun({ status: "interrupted" }))).toBe(false);
    expect(resumeOffered(flowRun({ paused: true }))).toBe(true);
    expect(resumeOffered(flowRun())).toBe(false);
    expect(stopOffered(flowRun({ status: "suspended" }))).toBe(true);
    expect(stopOffered(flowRun({ status: "canceled" }))).toBe(false);
  });

  it("never restarts a child run that is over, whatever its end, but still one under way that waits", () => {
    expect(restartOffered(childRun("success"))).toBe(false);
    expect(restartOffered(childRun("failed"))).toBe(false);
    expect(restartOffered(childRun("canceled"))).toBe(false);
    expect(restartOffered(childRun("running"))).toBe(false);
    expect(restartOffered(childRun("waiting"))).toBe(true);
    expect(restartOffered(childRun("interrupted"))).toBe(true);
  });

  it("restarts from a played step while no step runs, an ended run too", () => {
    expect(restartOffered(flowRun({ status: "running" }))).toBe(false);
    expect(restartOffered(flowRun({ status: "waiting" }))).toBe(true);
    expect(restartOffered(flowRun({ status: "success" }))).toBe(true);
    expect(playedSteps(flowRun()).map(({ index }) => index)).toEqual([0, 1]);
  });
});

describe("the plan of a restart", () => {
  it("says what replays, what keeps its results, and offers the input of a skill step", () => {
    expect(restartPlan(flowRun(), 0)).toEqual({
      title: "Restart /ship from plan?",
      summary:
        "Steps 1 to 3 run again, with the flow as it was when the run started.",
      replayed: [
        expect.objectContaining({ index: 0, note: "new session, round 2" }),
        expect.objectContaining({
          index: 1,
          note: "ran before · its results stay as an old round",
        }),
        expect.objectContaining({ index: 2, note: "not run yet" }),
      ],
      input: "the bug",
      confirm: "Restart from plan",
    });
  });

  it("names a script step by its id, offers it no input, and counts the steps kept", () => {
    const plan = restartPlan(flowRun(), 1);
    expect(plan?.title).toBe("Restart /ship from tests?");
    expect(plan?.summary).toBe(
      "Steps 2 to 3 run again, with the flow as it was when the run started. Step 1 keeps its results.",
    );
    expect(plan?.replayed[0]?.note).toBe("runs again, round 2");
    expect(plan?.input).toBeNull();
    expect(restartPlan(flowRun(), 2)?.summary).toBe(
      "Step 3 runs again, with the flow as it was when the run started. Steps 1 to 2 keep their results.",
    );
    expect(restartPlan(flowRun(), 3)).toBeNull();
  });
});
