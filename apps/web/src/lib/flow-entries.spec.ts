import type { FlowRun, TaskRun, TaskRunStep } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  currentSessionOf,
  nextStepOffered,
  rerunOffered,
  stepLabel,
  sessionStepOf,
  stepSessionEntries,
  taskFlowEntries,
  taskRunOf,
} from "~/lib/flow-entries";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";
const PLAN_SESSION = "0190a4c0-0000-7000-9000-000000000001";
const REVIEW_SESSION = "0190a4c0-0000-7000-9000-000000000002";

function stepOf({
  seq,
  stepId,
  target,
}: Pick<TaskRunStep, "seq" | "stepId" | "target">): TaskRunStep {
  return {
    agent: target.kind === "session" ? "claude" : null,
    workflow: null,
    seq,
    stepId,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: "success",
    target,
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    sub: null,
  };
}

function taskRun(overrides: Partial<TaskRun> = {}): TaskRun {
  return {
    agent: "claude",
    taskId: TASK_ID,
    runId: "run-1",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 3,
    outputs: [],
    steps: [
      stepOf({
        seq: 0,
        stepId: "plan",
        target: { kind: "session", sessionId: PLAN_SESSION },
      }),
      stepOf({
        seq: 1,
        stepId: "review",
        target: { kind: "session", sessionId: REVIEW_SESSION },
      }),
    ],
    ...overrides,
  };
}

function flowRun(overrides: Partial<FlowRun> = {}): FlowRun {
  return {
    runId: "run-1",
    source: null,
    status: "running",
    flowName: "ship",
    steps: [
      {
        kind: "skill",
        id: "plan",
        skill: "plan",
        version: null,
        args: null,
        prompt: "/plan",
        transition: "waits",
        status: "success",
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
        status: "running",
        round: 0,
      },
      {
        kind: "skill",
        id: "open-pr",
        skill: "open-pr",
        version: null,
        args: null,
        prompt: "/open-pr",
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
    upcoming: 2,
    next: null,
    parent: null,
    ...overrides,
  };
}

describe("the run a task's flow entries act on", () => {
  it("is the task's latest run", () => {
    const first = taskRun({ runId: "run-1" });
    const latest = taskRun({ runId: "run-2" });
    const other = taskRun({ runId: "run-3", taskId: OTHER_TASK_ID });

    expect(taskRunOf([first, latest, other], TASK_ID)).toBe(latest);
    expect(taskRunOf([other], TASK_ID)).toBeNull();
  });

  it("is moved on from the session of its latest step", () => {
    expect(currentSessionOf(taskRun())).toBe(REVIEW_SESSION);
    expect(
      currentSessionOf(
        taskRun({
          steps: [
            stepOf({
              seq: 0,
              stepId: "plan",
              target: { kind: "session", sessionId: PLAN_SESSION },
            }),
            stepOf({
              seq: 1,
              stepId: "lint",
              target: { kind: "step", runId: "run-1", seq: 1 },
            }),
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe("a task with a flow", () => {
  it("offers its next step, named by the step, then its graph", () => {
    expect(
      taskFlowEntries({
        run: taskRun(),
        flow: flowRun(),
        worktreeReady: true,
      }).map(({ id, label, shortcut }) => [id, label, shortcut]),
    ).toEqual([
      ["next-step", "Next step: /open-pr", "next-flow-step"],
      ["open-graph", "Open flow graph", "toggle-flow-graph"],
    ]);
  });

  it("names the next step plainly when the flow has none left to name", () => {
    expect(
      taskFlowEntries({
        run: taskRun(),
        flow: flowRun({ upcoming: null }),
        worktreeReady: true,
      })[0]?.label,
    ).toBe("Next step");
  });

  it("offers only its graph while the next step cannot be started", () => {
    for (const flow of [
      null,
      flowRun({ status: "failed" }),
      flowRun({ done: true }),
      flowRun({ missing: ["pr"] }),
      flowRun({ stop: { kind: "answer", answer: null } }),
      flowRun({ next: { kind: "session", sessionId: PLAN_SESSION } }),
    ]) {
      expect(
        taskFlowEntries({ run: taskRun(), flow, worktreeReady: true }).map(
          ({ id }) => id,
        ),
      ).toEqual(["open-graph"]);
    }
  });

  it("offers nothing to a task without a flow", () => {
    expect(
      taskFlowEntries({ run: null, flow: null, worktreeReady: true }),
    ).toEqual([]);
  });

  it("offers only its graph while its worktree is missing", () => {
    expect(
      taskFlowEntries({
        run: taskRun(),
        flow: flowRun(),
        worktreeReady: false,
      }).map(({ id }) => id),
    ).toEqual(["open-graph"]);
  });

  it("opens the graph by a link to the task, at the step asked", () => {
    const [, graph] = taskFlowEntries({
      run: taskRun(),
      flow: flowRun(),
      worktreeReady: true,
    });
    expect(graph?.link).toMatchObject({
      to: "/tasks/$taskId",
      params: { taskId: taskRun().taskId },
      search: { graph: true },
    });
    const review = taskRun().steps[1];
    if (review === undefined) throw new Error("no review step");
    expect(
      stepSessionEntries({ run: taskRun(), step: review, flow: flowRun() })[0]
        ?.link?.search,
    ).toMatchObject({
      graph: true,
      graphStep: review.stepId,
      run: taskRun().runId,
    });
  });

  it("finds the step of a session in the run that played it, not only in the last one", () => {
    const [step] = taskRun().steps;
    if (step === undefined) throw new Error("no step");
    const played = {
      ...step,
      target: { kind: "session" as const, sessionId: "played-before" },
    };
    const earlier = { ...taskRun(), runId: "earlier", steps: [played] };
    const { taskId } = taskRun();
    const runs = [earlier, taskRun()];

    expect(sessionStepOf(runs, { taskId, sessionId: "played-before" })).toEqual(
      { run: earlier, step: played },
    );
    expect(sessionStepOf(runs, { taskId, sessionId: "unknown" })).toBeNull();
  });

  it("answers the step that runs the sub-flow for a session played inside it", () => {
    const { sub: _none, ...inner } = stepOf({
      seq: 0,
      stepId: "research",
      target: { kind: "session", sessionId: "deep" },
    });
    const played: TaskRunStep = {
      ...stepOf({
        seq: 0,
        stepId: "try",
        target: { kind: "step", runId: "run-1", seq: 0 },
      }),
      sub: {
        runId: "child",
        flowName: "final",
        status: "success",
        stop: null,
        paused: false,
        stepIndex: 0,
        stepCount: 1,
        steps: [inner],
      },
    };
    const run = taskRun({ steps: [played] });

    expect(
      sessionStepOf([run], { taskId: run.taskId, sessionId: "deep" }),
    ).toEqual({ run, step: played });
  });
});

describe("the next step", () => {
  it("is offered while the flow waits on its current step", () => {
    expect(nextStepOffered(flowRun())).toBe(true);
    expect(nextStepOffered(flowRun({ done: true }))).toBe(false);
    expect(nextStepOffered(flowRun({ status: "canceled" }))).toBe(false);
  });

  it("reads a skill with its arguments, its references cut out, though its flow gives it an id, and any other step by its name", () => {
    const judge = {
      kind: "skill" as const,
      id: "judge-2",
      skill: "judge",
      version: null,
      args: "Compare ${{ steps.try.dir }}: ${{ steps.try.variants }}",
      prompt: "/judge",
      transition: "goes-on" as const,
      status: null,
      round: 0,
    };
    expect(stepLabel(judge)).toBe("/judge Compare …: …");
    expect(stepLabel({ ...judge, id: "rank" })).toBe("/judge Compare …: …");
    expect(
      stepLabel({
        kind: "skill",
        id: "fix",
        skill: "fix",
        version: null,
        args: "the $ARGUMENTS",
        prompt: "/fix",
        transition: "waits",
        status: null,
        round: 0,
      }),
    ).toBe("/fix the …");
    expect(
      stepLabel({
        kind: "script",
        id: "lint",
        path: "scripts/lint.sh",
        transition: "goes-on",
        outputs: {},
        status: null,
        round: 0,
      }),
    ).toBe("lint");
  });
});

describe("a step's session", () => {
  const review = taskRun().steps[1];
  const plan = taskRun().steps[0];

  it("is run again when its step stands still, held, failed or interrupted", () => {
    const waiting = (overrides: Partial<FlowRun> = {}): FlowRun =>
      flowRun({ status: "waiting", ...overrides });
    expect(rerunOffered(waiting({ missing: ["pr"] }))).toBe(true);
    expect(
      rerunOffered(waiting({ stop: { kind: "answer", answer: "x" } })),
    ).toBe(true);
    expect(rerunOffered(waiting({ stop: { kind: "failed" } }))).toBe(true);
    expect(rerunOffered(waiting())).toBe(true);
    expect(rerunOffered(flowRun({ status: "interrupted" }))).toBe(true);
    expect(rerunOffered(flowRun())).toBe(false);
    expect(rerunOffered(flowRun({ status: "success" }))).toBe(false);
    expect(
      rerunOffered(
        waiting({
          missing: ["pr"],
          stop: { kind: "limit", max: 2, target: "fix" },
        }),
      ),
    ).toBe(false);
    expect(
      rerunOffered(waiting({ stop: { kind: "needs", steps: ["open-pr"] } })),
    ).toBe(false);
  });

  it("is not run again when its step ended well and the flow is paused after it", () => {
    const [first] = flowRun().steps;
    if (first === undefined) throw new Error("no first step");
    const paused = (status: FlowRun["steps"][number]["status"]): FlowRun =>
      flowRun({
        status: "waiting",
        paused: true,
        stop: { kind: "paused" },
        stepIndex: 0,
        steps: [{ ...first, status }],
      });
    expect(rerunOffered(paused("success"))).toBe(false);
    expect(
      rerunOffered({ ...paused("failed"), stop: { kind: "failed" } }),
    ).toBe(true);
    expect(
      rerunOffered({ ...paused("waiting"), stop: null, missing: ["pr"] }),
    ).toBe(true);
  });

  it("offers to run its step again, then to show it in the graph", () => {
    if (review === undefined) throw new Error("no review step");
    expect(
      stepSessionEntries({
        run: taskRun(),
        step: review,
        flow: flowRun({ status: "waiting", missing: ["pr"] }),
      }).map(({ id, label, shortcut }) => [id, label, shortcut]),
    ).toEqual([
      ["rerun-step", "Run this step again", null],
      ["show-in-graph", "Show in the graph", null],
    ]);
  });

  it("only shows in the graph a step the run has gone past, or one going on", () => {
    if (review === undefined || plan === undefined) throw new Error("no step");
    expect(
      stepSessionEntries({ run: taskRun(), step: plan, flow: flowRun() }).map(
        ({ id }) => id,
      ),
    ).toEqual(["show-in-graph"]);
    expect(
      stepSessionEntries({ run: taskRun(), step: review, flow: flowRun() }).map(
        ({ id }) => id,
      ),
    ).toEqual(["show-in-graph"]);
    expect(
      stepSessionEntries({
        run: taskRun(),
        step: plan,
        flow: flowRun({
          status: "waiting",
          seq: 0,
          stepIndex: 0,
          missing: ["plan"],
        }),
      }).map(({ id }) => id),
    ).toEqual(["show-in-graph"]);
  });
});
