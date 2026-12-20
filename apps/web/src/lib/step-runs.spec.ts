import type {
  StepRun,
  StepWithRuns,
  StepsOfRun,
  StepScriptRunRow,
  TaskRun,
} from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  stepRunsAt,
  roundText,
  runSummary,
  stepLabel,
  stepLines,
} from "~/lib/step-runs";

function sessionStepRun(
  seq: number,
  stepRun: Partial<StepRun> & { stepId: string; sessionId: string },
): StepRun {
  return {
    seq,
    stepId: stepRun.stepId,
    round: stepRun.round ?? 0,
    looped: stepRun.looped ?? false,
    kept: false,
    status: stepRun.status ?? "success",
    target: { kind: "session", sessionId: stepRun.sessionId },
    item: stepRun.item ?? null,
    outputs: [],
    answer: stepRun.answer ?? null,
    startedAt: stepRun.startedAt ?? `2026-12-18T10:0${seq}:00.000Z`,
    endedAt:
      stepRun.endedAt === undefined
        ? `2026-12-18T10:0${seq}:30.000Z`
        : stepRun.endedAt,
  };
}

function scriptStepRun(
  seq: number,
  stepRun: Partial<StepRun> & { stepId: string },
): StepRun {
  return {
    ...sessionStepRun(seq, { ...stepRun, sessionId: "" }),
    target: { kind: "step", runId: "run-1", seq },
  };
}

function row(step: Partial<StepWithRuns> & { id: string }): StepWithRuns {
  return {
    id: step.id,
    does: step.does ?? step.id,
    next: step.next ?? [],
    status: step.status === undefined ? "success" : step.status,
    session: step.session === undefined ? "new" : step.session,
    max: step.max ?? null,
    stepRuns: step.stepRuns ?? [],
  };
}

function script(seq: number, exitCode: number | null): StepScriptRunRow {
  return {
    seq,
    round: 0,
    ending: exitCode === null ? null : "code",
    exitCode,
    startedAt: `2026-12-18T10:0${seq}:00.000Z`,
    endedAt: exitCode === null ? null : `2026-12-18T10:0${seq}:48.000Z`,
  };
}

const LOOPED: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  base: "origin/main",
  steps: [
    row({
      id: "plan",
      stepRuns: [sessionStepRun(0, { stepId: "plan", sessionId: "s-plan" })],
    }),
    row({
      id: "implement",
      session: "reuse",
      stepRuns: [
        sessionStepRun(1, {
          stepId: "implement",
          sessionId: "s-plan",
          looped: true,
        }),
        sessionStepRun(4, {
          stepId: "implement",
          sessionId: "s-plan",
          round: 1,
          looped: true,
        }),
      ],
    }),
    row({
      id: "tests",
      session: null,
      stepRuns: [
        scriptStepRun(2, { stepId: "tests", status: "failed" }),
        scriptStepRun(5, { stepId: "tests", round: 1, looped: true }),
      ],
    }),
    row({
      id: "review",
      status: "running",
      max: 2,
      stepRuns: [
        sessionStepRun(3, {
          stepId: "review",
          sessionId: "s-review-1",
          looped: true,
          answer: "rework",
        }),
        sessionStepRun(6, {
          stepId: "review",
          sessionId: "s-review-2",
          round: 1,
          looped: true,
          status: "running",
          endedAt: null,
        }),
      ],
    }),
    row({ id: "ship", status: null, session: "fork" }),
  ],
};

const SCRIPTS = [script(2, 1), script(5, 0)];

describe("roundText", () => {
  it("counts a step with a max: out of max + 1 step runs", () => {
    expect(roundText({ max: 2 }, { round: 1 })).toBe("round 2 of 3");
  });

  it("drops the total once a round goes past the max: of its step", () => {
    expect(roundText({ max: 1 }, { round: 1 })).toBe("round 2 of 2");
    expect(roundText({ max: 1 }, { round: 2 })).toBe("round 3");
  });

  it("counts a round without a total when the step has no max:", () => {
    expect(roundText({ max: null }, { round: 1 })).toBe("round 2");
  });

  it("says nothing of the first step run of a step without a max:", () => {
    expect(roundText({ max: null }, { round: 0 })).toBe("");
  });
});

describe("stepLines", () => {
  const lines = stepLines(LOOPED, SCRIPTS);

  it("gives one line per step of the flow, a script as a log", () => {
    expect(lines.map((line) => [line.id, line.kind])).toEqual([
      ["plan", "session"],
      ["implement", "session"],
      ["tests", "log"],
      ["review", "session"],
      ["ship", "session"],
    ]);
  });

  it("names each status, a running step by its round", () => {
    expect(lines.map((line) => line.state)).toEqual([
      "Done",
      "Done",
      "Done",
      "round 2 of 3",
      "Not reached",
    ]);
  });

  it("notes where a session comes from and the exit code of a script", () => {
    expect(lines.map((line) => line.note)).toEqual([
      "same session as implement",
      "reuses the session of plan",
      "exit 0",
      null,
      "forks the session of review",
    ]);
  });

  it("counts rounds of one session, sessions, and runs of a script", () => {
    expect(lines.map((line) => line.pill)).toEqual([
      null,
      "2 rounds",
      "2 runs",
      "2 sessions",
      null,
    ]);
  });

  it("lines up the step runs of every step, and nests in the list only those of a step played more than once", () => {
    expect(
      lines.map((line) =>
        line.stepRuns.map((stepRun) => [stepRun.label, stepRun.note]),
      ),
    ).toEqual([
      [["Round 1", "Done"]],
      [
        ["Round 1", "after plan"],
        ["Round 2", "after review · 1 asked for rework"],
      ],
      [
        ["Run 1", "exit 1 · 48s"],
        ["Run 2", "exit 0"],
      ],
      [
        ["review · 1", "rework"],
        ["review · 2", "Working"],
      ],
      [],
    ]);
    expect(lines.map((line) => line.listsRuns)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it("dates a step by its last step run, a running one as live", () => {
    expect(lines.map((line) => [line.live, line.at])).toEqual([
      [false, "2026-12-18T10:00:30.000Z"],
      [false, "2026-12-18T10:04:30.000Z"],
      [false, "2026-12-18T10:05:30.000Z"],
      [true, "2026-12-18T10:06:00.000Z"],
      [false, null],
    ]);
  });

  it("counts the items of a foreach step, even a single one", () => {
    const [line] = stepLines(
      {
        ...LOOPED,
        steps: [
          row({
            id: "fix",
            stepRuns: [
              sessionStepRun(0, {
                stepId: "fix",
                sessionId: "s-1",
                item: { index: 0, count: 1, label: "auth.ts" },
              }),
            ],
          }),
        ],
      },
      [],
    );
    expect([
      line?.pill,
      line?.stepRuns.map((stepRun) => stepRun.label),
    ]).toEqual(["1 item", ["fix · auth.ts"]]);
  });

  it("leaves the exit code out while a script still runs", () => {
    const [line] = stepLines(
      {
        ...LOOPED,
        steps: [
          row({
            id: "tests",
            session: null,
            status: "running",
            stepRuns: [
              scriptStepRun(0, {
                stepId: "tests",
                status: "running",
                endedAt: null,
              }),
            ],
          }),
        ],
      },
      [script(0, null)],
    );
    expect([line?.state, line?.note]).toEqual(["Working", null]);
  });
});

describe("runSummary", () => {
  const run: TaskRun = {
    taskId: "task-1",
    runId: "run-1",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stepIndex: 3,
    stepCount: 5,
    outputs: [],
    steps: LOOPED.steps.flatMap((step) => step.stepRuns),
  };

  it("names the current step, its round and its place", () => {
    expect(runSummary(run, LOOPED)).toEqual({
      text: "review · round 2 of 3",
      place: "Step 4 of 5",
      open: { kind: "session", sessionId: "s-review-2" },
    });
  });

  it("says Done once the run succeeded, with nothing to open", () => {
    expect(runSummary({ ...run, status: "success" }, LOOPED)).toEqual({
      text: "Done",
      place: null,
      open: null,
    });
  });

  it("says where a failed run stopped and opens that step", () => {
    expect(
      runSummary({ ...run, status: "failed", stepIndex: 2 }, LOOPED),
    ).toEqual({
      text: "Failed at tests",
      place: null,
      open: { kind: "step", runId: "run-1", seq: 5 },
    });
  });
});

describe("stepLabel", () => {
  it("adds the round of a looped step and the label of its item", () => {
    expect(
      stepLabel(
        "fix",
        sessionStepRun(0, {
          stepId: "fix",
          sessionId: "s",
          round: 1,
          looped: true,
          item: { index: 0, count: 2, label: "a.ts" },
        }),
      ),
    ).toBe("fix · 2 · a.ts");
  });

  it("formats the round as a number", () => {
    expect(
      stepLabel(
        "fix",
        sessionStepRun(0, {
          stepId: "fix",
          sessionId: "s",
          round: 1233,
          looped: true,
        }),
      ),
    ).toBe("fix · 1,234");
  });
});

describe("stepRunsAt", () => {
  it("gives the step runs of the step a seq belongs to, titled by its step and round", () => {
    const rounds = stepRunsAt({ run: LOOPED, scripts: SCRIPTS, seq: 6 });

    expect(rounds?.title).toBe("review · round 2 of 3");
    expect(rounds?.stepId).toBe("review");
    expect(rounds?.kind).toBe("session");
    expect(rounds?.stepRuns.map((stepRun) => stepRun.seq)).toEqual([3, 6]);
  });

  it("titles a first round without a round by its step run's label", () => {
    const rounds = stepRunsAt({ run: LOOPED, scripts: SCRIPTS, seq: 2 });

    expect(rounds?.title).toBe("Run 1");
    expect(rounds?.kind).toBe("log");
  });

  it("gives nothing for a step played once or a seq the run does not have", () => {
    expect(stepRunsAt({ run: LOOPED, scripts: SCRIPTS, seq: 0 })).toBeNull();
    expect(stepRunsAt({ run: LOOPED, scripts: SCRIPTS, seq: 42 })).toBeNull();
  });
});
