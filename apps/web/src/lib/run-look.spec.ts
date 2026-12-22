import type { SubFlowRun, TaskRun, TaskRunStep } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { runLook, stepLook, waitingSubFlowOf } from "~/lib/run-look";

type Played = Pick<TaskRunStep, "status" | "sub">;

type Shown = Pick<TaskRun, "status" | "stop" | "paused"> & {
  steps: Played[];
};

const FAILED = { kind: "failed" } as const;

const PAUSED = { kind: "paused" } as const;

const LIMIT = { kind: "limit", max: 2, target: "build" } as const;

function playing(
  child: SubFlowRun | null,
  status: TaskRunStep["status"] = "running",
): Played {
  return { status, sub: child };
}

function sub(over: Partial<SubFlowRun>): SubFlowRun {
  return {
    runId: "child",
    flowName: "final",
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    steps: [],
    ...over,
  };
}

const FAILED_CHILD = sub({ status: "waiting", stop: FAILED });

const ASKING_CHILD = sub({ status: "suspended" });

function run(over: Partial<Shown>): Shown {
  return {
    status: "running",
    stop: null,
    paused: false,
    steps: [playing(null)],
    ...over,
  };
}

describe("runLook", () => {
  it.each<[string, Partial<Shown>, string, string]>([
    [
      "stopped on a step that failed",
      { status: "waiting", stop: FAILED },
      "Failed",
      "failed",
    ],
    [
      "stopped on the steps its step needs",
      { status: "waiting", stop: { kind: "needs", steps: ["build"] } },
      "Waiting",
      "needs-input",
    ],
    [
      "paused on the steps its step needs",
      {
        status: "waiting",
        stop: { kind: "needs", steps: ["build"] },
        paused: true,
      },
      "Waiting",
      "needs-input",
    ],
    [
      "paused at its limit",
      { status: "waiting", stop: LIMIT, paused: true },
      "Paused",
      "paused",
    ],
    [
      "paused on an answer its step does not list",
      {
        status: "waiting",
        stop: { kind: "answer", answer: "maybe" },
        paused: true,
      },
      "Paused",
      "paused",
    ],
    [
      "paused on a step that misses an output",
      { status: "waiting", paused: true, steps: [playing(null, "waiting")] },
      "Paused",
      "paused",
    ],
    [
      "stopped at its limit",
      { status: "waiting", stop: LIMIT },
      "Waiting",
      "needs-input",
    ],
    [
      "waiting on one lane while another failed",
      {
        status: "waiting",
        steps: [playing(null, "failed"), playing(null, "waiting")],
      },
      "Waiting",
      "needs-input",
    ],
    [
      "paused between two steps",
      { status: "waiting", stop: PAUSED, paused: true },
      "Paused",
      "paused",
    ],
    [
      "paused while its step still works",
      { paused: true },
      "Pausing",
      "paused",
    ],
    [
      "paused while a lane beside the last one still works",
      {
        paused: true,
        steps: [playing(null), playing(null, "success")],
      },
      "Pausing",
      "paused",
    ],
    [
      "failed and paused",
      { status: "waiting", stop: FAILED, paused: true },
      "Failed",
      "failed",
    ],
    [
      "interrupted while it was paused",
      {
        status: "interrupted",
        paused: true,
        steps: [playing(null, "interrupted")],
      },
      "Interrupted",
      "failed",
    ],
    [
      "paused on a question",
      {
        status: "suspended",
        paused: true,
        steps: [playing(null, "suspended")],
      },
      "Suspended",
      "needs-input",
    ],
    [
      "over, whatever its pause",
      { status: "canceled", paused: true, steps: [playing(null, "failed")] },
      "Canceled",
      "idle",
    ],
    [
      "playing a sub-flow that failed",
      { steps: [playing(FAILED_CHILD)] },
      "Sub-flow waits for a decision",
      "failed",
    ],
    [
      "paused while its sub-flow asks a question",
      { paused: true, steps: [playing(ASKING_CHILD)] },
      "Sub-flow waits for a decision",
      "needs-input",
    ],
  ])("shows a run %s", (_, over, label, glyph) => {
    expect(runLook(run(over))).toMatchObject({ label, glyph });
  });
});

describe("stepLook", () => {
  it.each([
    [FAILED_CHILD, "Sub-flow waits for a decision", "failed"],
    [sub({ status: "interrupted" }), "Sub-flow waits for a decision", "failed"],
    [
      sub({ status: "interrupted", paused: true }),
      "Sub-flow waits for a decision",
      "failed",
    ],
    [ASKING_CHILD, "Sub-flow waits for a decision", "needs-input"],
    [
      sub({ status: "suspended", paused: true }),
      "Sub-flow waits for a decision",
      "needs-input",
    ],
    [
      sub({ status: "waiting", stop: LIMIT }),
      "Sub-flow waits for a decision",
      "needs-input",
    ],
    [sub({ status: "waiting" }), "Sub-flow waiting", "needs-input"],
    [
      sub({ status: "waiting", stop: PAUSED, paused: true }),
      "Sub-flow paused",
      "paused",
    ],
    [
      sub({ status: "waiting", stop: LIMIT, paused: true }),
      "Sub-flow paused",
      "paused",
    ],
    [sub({ paused: true }), "Sub-flow pausing", "paused"],
    [sub({}), "Working", "working"],
    [null, "Working", "working"],
  ] as const)(
    "shows a step by the sub-flow it plays",
    (child, label, glyph) => {
      expect(stepLook(playing(child))).toMatchObject({ label, glyph });
    },
  );

  it("shows a step that ended by its own status", () => {
    expect(stepLook(playing(FAILED_CHILD, "failed")).label).toBe("Failed");
  });
});

describe("waitingSubFlowOf", () => {
  it("picks the sub-flow that needs a decision before the one that is paused", () => {
    const paused = sub({ runId: "paused", paused: true });

    expect(
      waitingSubFlowOf([playing(paused), playing(FAILED_CHILD)]),
    ).toMatchObject({ kind: "decision", sub: { runId: "child" } });
  });
});
