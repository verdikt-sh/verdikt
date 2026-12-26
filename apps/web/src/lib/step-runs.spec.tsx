import type {
  StepAttempt,
  StepRun,
  StepWithRuns,
  StepsOfRun,
  StepScriptRunRow,
  SubFlowRun,
  TaskRun,
} from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { lanesOf } from "~/lib/lanes";
import { leftVariantAt, variantsPickedFrom } from "~/lib/left-variants";
import { runSummary } from "~/lib/run-summary";
import {
  stepRunsAt,
  roundText,
  stepLabel,
  stepLines,
  variantPartAt,
} from "~/lib/step-runs";
import { variantMarkOf } from "~/lib/step-variants";

function shownLines(run: StepsOfRun, scripts: readonly StepScriptRunRow[]) {
  return stepLines({ run, scripts, runSteps: [] });
}

function sessionStepRun(
  seq: number,
  stepRun: Partial<StepRun> & { stepId: string; sessionId: string },
): StepRun {
  return {
    agent: "claude",
    workflow: null,
    seq,
    stepId: stepRun.stepId,
    round: stepRun.round ?? 0,
    looped: stepRun.looped ?? false,
    earlierSessionIds: stepRun.earlierSessionIds ?? [],
    attempts: stepRun.attempts ?? [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: stepRun.status ?? "success",
    target: { kind: "session", sessionId: stepRun.sessionId },
    item: stepRun.item ?? null,
    lane: stepRun.lane ?? null,
    workspace: stepRun.workspace ?? "shared",
    merge: stepRun.merge ?? null,
    join: stepRun.join ?? null,
    resolving: stepRun.resolving ?? null,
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
    agent: "claude",
    id: step.id,
    kind: step.kind ?? (step.session === null ? "script" : "skill"),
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
    attempt: 0,
    ending: exitCode === null ? null : "code",
    exitCode,
    startedAt: `2026-12-18T10:0${seq}:00.000Z`,
    endedAt: exitCode === null ? null : `2026-12-18T10:0${seq}:48.000Z`,
  };
}

const LOOPED: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  source: { kind: "base", ref: "origin/main", commit: "c0ffee" },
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
          earlierSessionIds: [],
          answer: "rework",
        }),
        sessionStepRun(6, {
          stepId: "review",
          sessionId: "s-review-2",
          round: 1,
          looped: true,
          earlierSessionIds: [],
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
  const lines = shownLines(LOOPED, SCRIPTS);

  it("gives one line per step of the flow, a script as a log", () => {
    expect(lines.map((line) => [line.id, line.kind])).toEqual([
      ["plan", "session"],
      ["implement", "session"],
      ["tests", "log"],
      ["review", "session"],
      ["ship", "session"],
    ]);
  });

  it("names a workflow step by its workflow, as the session it opens", () => {
    const workflow = row({
      id: "agents",
      kind: "workflow",
      does: "workflow ship-deep",
      session: null,
    });

    expect(
      shownLines({ ...LOOPED, steps: [workflow] }, []).map((line) => [
        line.name,
        line.kind,
      ]),
    ).toEqual([["workflow ship-deep", "session"]]);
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
    const [line] = shownLines(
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
    const [line] = shownLines(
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

function variant(
  over: Partial<NonNullable<StepRun["variants"]>[number]> & {
    label: string;
    rank: number;
  },
): NonNullable<StepRun["variants"]>[number] {
  return {
    status: null,
    kept: null,
    skill: "implement",
    model: "opus",
    dir: `.verdikt/runs/r1/try/${over.label}`,
    documents: `variants/${over.label}`,
    seq: null,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
    ...over,
  };
}

function tried(variants: NonNullable<StepRun["variants"]>): StepsOfRun {
  const played = variants.filter((one) => one.seq !== null);
  return {
    startedAt: "2026-12-18T10:00:00.000Z",
    source: { kind: "base", ref: "origin/main", commit: "c0ffee" },
    steps: [
      row({
        id: "try",
        status: played.some((one) => one.status === "running")
          ? "running"
          : "success",
        stepRuns: played.map((one, index) => ({
          ...sessionStepRun(one.seq ?? 0, {
            stepId: "try",
            sessionId: `s${String(index)}`,
            status: one.status ?? "success",
            item: { index, count: variants.length, label: one.label },
            ...(one.status === "running" ? { endedAt: null } : {}),
          }),
          variants,
        })),
      }),
    ],
  };
}

describe("stepLines, a step of variants", () => {
  it("counts every variant, says which one plays, and lists the queued ones with no link", () => {
    const [line] = shownLines(
      tried([
        variant({ label: "careful", rank: 1, status: "success", seq: 1 }),
        variant({
          label: "deep",
          rank: 2,
          status: "running",
          seq: 2,
          model: null,
          skill: null,
        }),
        variant({
          label: "terse",
          rank: 3,
          skill: "terse-plan",
          model: "haiku",
        }),
      ]),
      [],
    );

    expect(line).toMatchObject({
      pill: "3 variants",
      state: "variant 2 of 3",
      listsRuns: false,
    });
    expect(
      line?.variants?.map(({ label, rank, note, target, colour }) => ({
        label,
        rank,
        note,
        target,
        colour,
      })),
    ).toEqual([
      {
        label: "careful",
        rank: 1,
        note: "skill /implement · opus · changes set aside",
        target: { kind: "session", sessionId: "s0" },
        colour: null,
      },
      {
        label: "deep",
        rank: 2,
        note: "Working",
        target: { kind: "session", sessionId: "s1" },
        colour: null,
      },
      {
        label: "terse",
        rank: 3,
        note: "skill /terse-plan · haiku · queued, starts from the same point",
        target: null,
        colour: null,
      },
    ]);
  });

  it("counts parts, not variants, for lanes that merge: all joins, and says which part plays", () => {
    const steps = tried([
      variant({ label: "api", rank: 1, status: "running", seq: 1 }),
      variant({ label: "ui", rank: 2, status: "running", seq: 2 }),
    ]);
    const parts = {
      ...steps,
      steps: steps.steps.map((step) => ({
        ...step,
        stepRuns: step.stepRuns.map((stepRun) => ({
          ...stepRun,
          join: "all" as const,
        })),
      })),
    };

    const [line] = shownLines(parts, []);

    expect(line).toMatchObject({ pill: "2 parts", state: "part 1 of 2" });
  });

  it("says which variant was kept once the choice is made, and lists no variants for an ordinary foreach", () => {
    const [line] = shownLines(
      tried([
        variant({
          label: "careful",
          rank: 1,
          status: "success",
          seq: 1,
          kept: "not-kept",
        }),
        variant({
          label: "terse",
          rank: 2,
          status: "failed",
          seq: 2,
          kept: "kept",
        }),
      ]),
      [],
    );

    expect(line?.state).toBe("Done");
    expect(line?.variants?.map(({ note }) => note)).toEqual([
      "skill /implement · opus · not kept",
      "skill /implement · opus · kept",
    ]);
    expect(line?.variants?.map(({ colour }) => colour)).toEqual([
      "bg-variant-1",
      "bg-variant-2",
    ]);
    expect(shownLines(LOOPED, [])[0]?.variants).toBeNull();
  });

  it("lists the variants of the last round once the step was played again", () => {
    const first = tried([
      variant({
        label: "careful",
        rank: 1,
        status: "success",
        seq: 1,
        kept: "kept",
      }),
    ]).steps[0];
    const second = tried([
      variant({ label: "careful", rank: 1, status: "failed", seq: 3 }),
      variant({ label: "terse", rank: 2, status: "running", seq: 4 }),
    ]).steps[0];
    const [line] = shownLines(
      {
        startedAt: "2026-12-18T10:00:00.000Z",
        source: null,
        steps: [
          row({
            id: "try",
            status: "running",
            stepRuns: [
              ...(first?.stepRuns ?? []).map((stepRun) => ({
                ...stepRun,
                join: "winner" as const,
                keepFailure: "the merge conflicts",
              })),
              ...(second?.stepRuns ?? []).map((stepRun) => ({
                ...stepRun,
                round: 1,
                join: "all" as const,
              })),
            ],
          }),
        ],
      },
      [],
    );

    expect(line).toMatchObject({
      pill: "2 parts",
      state: "part 2 of 2",
      keepFailure: null,
    });
    expect(line?.variants?.map(({ look }) => look?.label)).toEqual([
      "Failed",
      "Working",
    ]);
  });

  it("says budget reached for a variant stopped at its budget, with its declared limit and never a count of tokens used", () => {
    const stopped = variant({
      label: "careful",
      rank: 1,
      status: "success",
      seq: 1,
      budget: { minutes: 30, tokens: 400_000 },
      budgetReached: true,
    });
    const variants = [
      stopped,
      variant({ label: "terse", rank: 2, status: "running", seq: 2 }),
    ];
    const [line] = shownLines(tried(variants), []);

    expect(line?.variants?.map(({ note }) => note)).toEqual([
      "skill /implement · opus · budget reached",
      "skill /implement · opus · Working",
    ]);
    expect(line?.variants?.some(({ note }) => /\d|tokens/u.test(note))).toBe(
      false,
    );
    expect(line?.variants?.[0]?.look).toMatchObject({
      label: "Budget reached",
      glyph: "failed",
      current: "danger",
    });
    expect(variants.map((one) => variantMarkOf(one))).toEqual([
      "budget reached",
      "working",
    ]);
    expect(variantMarkOf({ ...stopped, kept: "not-kept" })).toBe("not kept");
  });

  it("carries why a variant could not be set aside and why its keep failed, and nothing when all went well", () => {
    const steps = tried([
      variant({
        label: "careful",
        rank: 1,
        status: "failed",
        seq: 1,
        failure: "Its changes could not be set aside.",
      }),
      variant({ label: "terse", rank: 2, status: "success", seq: 2 }),
    ]);
    const [line] = shownLines(steps, []);

    expect(line?.variants?.map(({ failure }) => failure)).toEqual([
      "Its changes could not be set aside.",
      null,
    ]);
    expect(line?.keepFailure).toBeNull();

    const [kept] = shownLines(
      {
        ...steps,
        steps: steps.steps.map((step) => ({
          ...step,
          stepRuns: step.stepRuns.map((stepRun) => ({
            ...stepRun,
            keepFailure: "The winner could not be applied.",
          })),
        })),
      },
      [],
    );
    expect(kept?.keepFailure).toBe("The winner could not be applied.");
  });

  it("shows a variant by the sub-flow it plays, by its failure, and by its colour alone once the choice is made", () => {
    const failed = variant({ label: "a", rank: 1, status: "failed", seq: 1 });
    const steps = tried([
      failed,
      variant({ label: "b", rank: 2, status: "running", seq: 2 }),
      variant({ label: "c", rank: 3, failure: "No worktree." }),
      { ...failed, label: "d", rank: 4, seq: 4, kept: "not-kept" },
    ]);
    const child: SubFlowRun = {
      runId: "child",
      flowName: "final",
      status: "waiting",
      stop: { kind: "paused" },
      paused: true,
      stepIndex: 0,
      stepCount: 1,
      steps: [],
    };
    const [line] = stepLines({
      run: steps,
      scripts: [],
      runSteps: steps.steps.flatMap((step) =>
        step.stepRuns.map((stepRun) => ({
          ...stepRun,
          sub: stepRun.seq === 2 ? child : null,
        })),
      ),
    });

    expect(
      line?.variants?.map(({ look, note, live }) => ({
        glyph: look?.glyph,
        state: note.split(" · ").at(-1),
        live,
      })),
    ).toEqual([
      { glyph: "failed", state: "Failed", live: false },
      { glyph: "paused", state: "Sub-flow paused", live: false },
      { glyph: "failed", state: "Failed", live: false },
      { glyph: undefined, state: "not kept", live: false },
    ]);
    expect(line?.state).toBe("Sub-flow paused");
  });
});

describe("leftVariantAt", () => {
  const variants = [
    { label: "careful", rank: 1, kept: "kept" as const, seq: 1 },
    { label: "terse", rank: 2, kept: "not-kept" as const, seq: 2 },
  ].map((listed) => ({
    status: "success" as const,
    skill: null,
    model: null,
    dir: null,
    documents: `variants/${listed.label}`,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
    ...listed,
  }));
  const runs: TaskRun[] = [
    {
      agent: "claude",
      taskId: "task-1",
      runId: "run-1",
      flowName: "ship",
      number: 1,
      keptFrom: null,
      numbered: false,
      status: "success",
      stop: null,
      paused: false,
      stepIndex: 1,
      stepCount: 2,
      outputs: [],
      steps: variants.map(({ seq, label }) => ({
        seq,
        stepId: "try",
        workflow: null,
        round: 0,
        looped: false,
        earlierSessionIds: [],
        sub: null,
        kept: false,
        variants,
        keepFailure: null,
        status: "success",
        target: { kind: "session", sessionId: `s${String(seq)}` },
        item: { index: seq - 1, count: 2, label },
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        agent: "claude",
      })),
    },
  ];

  it("finds the variant a page shows when it was not kept, by its step or its session, and which one was", () => {
    const left = {
      variant: variants[1],
      kept: "careful",
      target: { kind: "session", sessionId: "s2" },
      isStep: true,
    };
    const at = (runId: string, seq: number) =>
      leftVariantAt(runs, { kind: "step", runId, seq });

    expect(at("run-1", 2)).toEqual(left);
    expect(leftVariantAt(runs, { kind: "session", sessionId: "s2" })).toEqual(
      left,
    );
    expect(at("run-1", 1)).toBeNull();
    expect(at("run-2", 2)).toBeNull();
    expect(
      leftVariantAt(runs, { kind: "session", sessionId: "s1" }),
    ).toBeNull();
  });

  it("finds it from a step of the sub-flow the variant ran", () => {
    const [run] = runs;
    const [, terse] = run?.steps ?? [];
    if (run === undefined || terse === undefined) throw new Error("no step");
    const { sub: _none, ...inner } = terse;
    const nested: TaskRun = {
      ...run,
      steps: [
        {
          ...terse,
          target: { kind: "step", runId: "run-1", seq: 2 },
          sub: {
            runId: "child",
            flowName: "final",
            status: "success",
            stop: null,
            paused: false,
            stepIndex: 0,
            stepCount: 1,
            steps: [
              {
                ...inner,
                seq: 0,
                variants: null,
                item: null,
                target: { kind: "session", sessionId: "deep" },
              },
            ],
          },
        },
      ],
    };

    expect(
      leftVariantAt([nested], { kind: "session", sessionId: "deep" }),
    ).toMatchObject({ kept: "careful", isStep: false });
    expect(
      leftVariantAt([nested], { kind: "step", runId: "child", seq: 0 }),
    ).toMatchObject({ variant: { label: "terse" } });
  });

  it("lists the variants a choice picked from, each with the page it opens", () => {
    const picked = (sessions: { id: string }[]) =>
      variantsPickedFrom(runs, {
        runId: "run-1",
        seq: 3,
        stepId: "try",
        sessions,
      }).map((one) => [one.variant.label, one.target]);

    expect(picked([{ id: "s1" }, { id: "s2" }])).toEqual([
      ["careful", { kind: "session", sessionId: "s1" }],
      ["terse", { kind: "session", sessionId: "s2" }],
    ]);
    expect(picked([{ id: "s2" }])[0]).toEqual([
      "careful",
      { kind: "step", runId: "run-1", seq: 1 },
    ]);
    expect(picked([{ id: "s1" }])[1]).toEqual([
      "terse",
      { kind: "step", runId: "run-1", seq: 2 },
    ]);
    expect(
      variantsPickedFrom(runs, {
        runId: "run-1",
        seq: 3,
        stepId: "other",
        sessions: [],
      }),
    ).toEqual([]);
  });

  it("tells the landing of a variant step and its variants apart from the other step runs", () => {
    expect(variantPartAt(runs, { kind: "step", runId: "run-1", seq: 0 })).toBe(
      "parent",
    );
    expect(variantPartAt(runs, { kind: "session", sessionId: "s2" })).toBe(
      "variant",
    );
    expect(
      variantPartAt(runs, { kind: "step", runId: "run-1", seq: 3 }),
    ).toBeNull();
    expect(
      variantPartAt(runs, { kind: "step", runId: "run-2", seq: 0 }),
    ).toBeNull();
    expect(
      variantPartAt(runs, { kind: "session", sessionId: "s9" }),
    ).toBeNull();
  });
});

describe("runSummary", () => {
  const run: TaskRun = {
    agent: "claude",
    taskId: "task-1",
    runId: "run-1",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 3,
    stepCount: 5,
    outputs: [],
    steps: LOOPED.steps
      .flatMap((step) => step.stepRuns)
      .map((stepRun) => ({ ...stepRun, sub: null })),
  };

  it("names the current step, its round and its place", () => {
    expect(runSummary(run, LOOPED)).toEqual({
      text: "review · round 2 of 3",
      place: "Step 4 of 5",
      open: { kind: "session", sessionId: "s-review-2" },
      answers: false,
    });
  });

  it("says a run stopped on its failed step failed there, and what its sub-flow waits for, opening the sub-step", () => {
    const [plan] = run.steps;
    if (plan === undefined) throw new Error("no step");
    const failed = { ...plan, status: "failed" as const };
    const child: SubFlowRun = {
      runId: "child",
      flowName: "final",
      status: "waiting",
      stop: { kind: "failed" },
      paused: false,
      stepIndex: 0,
      stepCount: 1,
      steps: [{ ...failed, target: { kind: "step", runId: "child", seq: 0 } }],
    };

    expect(
      runSummary(
        {
          ...run,
          status: "waiting",
          stop: { kind: "failed" },
          stepIndex: 0,
          steps: [failed],
        },
        LOOPED,
      ),
    ).toEqual({
      text: "Failed at plan",
      place: null,
      open: plan.target,
      answers: false,
    });
    expect(
      runSummary(
        {
          ...run,
          stepIndex: 0,
          steps: [{ ...plan, status: "running", sub: child }],
        },
        LOOPED,
      ),
    ).toEqual({
      text: "plan · sub-flow waits for a decision",
      place: "Step 1 of 5",
      open: { kind: "step", runId: "child", seq: 0 },
      answers: false,
    });
  });

  it("opens the question a sub-flow asks, not a step that failed before it", () => {
    const [plan] = run.steps;
    if (plan === undefined) throw new Error("no step");
    const target = { kind: "step", runId: "child", seq: 1 } as const;
    const child: SubFlowRun = {
      runId: "child",
      flowName: "final",
      status: "suspended",
      stop: null,
      paused: false,
      stepIndex: 1,
      stepCount: 2,
      steps: [
        { ...plan, status: "failed" },
        { ...plan, status: "suspended", target },
      ],
    };

    expect(
      runSummary(
        { ...run, steps: [{ ...plan, status: "running", sub: child }] },
        LOOPED,
      ).open,
    ).toEqual(target);
  });

  it("says Done once the run succeeded, with nothing to open", () => {
    expect(runSummary({ ...run, status: "success" }, LOOPED)).toEqual({
      text: "Done",
      place: null,
      open: null,
      answers: false,
    });
  });

  it("says where a failed run stopped and opens that step", () => {
    expect(
      runSummary({ ...run, status: "failed", stepIndex: 2 }, LOOPED),
    ).toEqual({
      text: "Failed at tests",
      place: null,
      open: { kind: "step", runId: "run-1", seq: 5 },
      answers: false,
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
          earlierSessionIds: [],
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

function laneRun(
  seq: number,
  { label, worktree }: { label: string; worktree: string | null },
): StepRun {
  return scriptStepRun(seq, {
    stepId: "parts",
    item: { index: seq - 1, count: 2, label },
    lane: { worktree, port: null },
    workspace: "own",
    merge: null,
    join: null,
    agent: null,
  });
}

function attempt(over: Partial<StepAttempt>): StepAttempt {
  return {
    attempt: 0,
    sessionId: null,
    status: "failed",
    failure: null,
    exitCode: null,
    signal: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:04.000Z",
    ...over,
  };
}

describe("the attempts of a step run", () => {
  const RETRIED: StepsOfRun = {
    ...LOOPED,
    steps: [
      row({
        id: "check",
        session: null,
        stepRuns: [
          scriptStepRun(0, {
            stepId: "check",
            attempts: [
              attempt({ exitCode: 1 }),
              attempt({ attempt: 1, status: null, endedAt: null }),
              attempt({ attempt: 2, status: "success", exitCode: 0 }),
            ],
          }),
          scriptStepRun(3, {
            stepId: "check",
            round: 1,
            attempts: [attempt({ status: "success", exitCode: 0 })],
          }),
        ],
      }),
      row({
        id: "fix",
        status: "failed",
        stepRuns: [
          sessionStepRun(1, {
            stepId: "fix",
            sessionId: "s-second",
            status: "failed",
            attempts: [
              attempt({ sessionId: "s-first", exitCode: 143 }),
              attempt({ attempt: 1, sessionId: "s-second" }),
            ],
          }),
        ],
      }),
    ],
  };
  const lines = shownLines(RETRIED, [{ ...script(0, 0), attempt: 2 }]);

  it("lists every attempt of a script with its round's, numbered as one series, each with how it ended", () => {
    expect(
      lines[0]?.stepRuns.map(({ pick, attempt: at, note, target }) => [
        pick,
        at,
        note,
        target,
      ]),
    ).toEqual([
      ["Run 1", 0, "exit 1 · 4s", { kind: "step", runId: "run-1", seq: 0 }],
      [
        "Run 2",
        1,
        "how it ended was not kept",
        { kind: "step", runId: "run-1", seq: 0 },
      ],
      ["Run 3", null, "exit 0", { kind: "step", runId: "run-1", seq: 0 }],
      ["Run 4", null, "exit 0", { kind: "step", runId: "run-1", seq: 3 }],
    ]);
    expect(lines[0]?.pill).toBe("4 runs");
  });

  it("opens an earlier attempt of an agent in the session it had", () => {
    expect(
      lines[1]?.stepRuns.map(({ label, note, target }) => [
        label,
        note,
        target,
      ]),
    ).toEqual([
      ["Run 1", "exit 143 · 4s", { kind: "session", sessionId: "s-first" }],
      ["Run 2", "Failed", { kind: "session", sessionId: "s-second" }],
    ]);
  });

  it("lists one entry per round in the menu of the step, which leaves its attempts to the row above the log", () => {
    const shown = stepRunsAt({ run: RETRIED, scripts: [], seq: 0 });
    expect(shown?.stepRuns.map((one) => [one.seq, one.attempt])).toEqual([
      [0, null],
      [3, null],
    ]);
    expect(shown?.shown).toBe(shown?.stepRuns[0]?.key);
  });
});

describe("lanesOf", () => {
  it("names each lane worktree a step played in, with the lane's name and what it runs, and falls back on the item's label before the lane has a worktree", () => {
    const step = row({
      id: "parts",
      does: "scripts/part.sh",
      session: null,
      stepRuns: [
        laneRun(1, { label: "api", worktree: "parts-api" }),
        laneRun(2, { label: "ui", worktree: null }),
      ],
    });

    expect(lanesOf(step)).toEqual([
      { worktree: "parts-api", name: "api", does: "scripts/part.sh" },
      { worktree: "ui", name: "ui", does: "scripts/part.sh" },
    ]);
  });

  it("says a lane of a session step runs its skill", () => {
    const step = row({
      id: "parts",
      does: "implement-ui",
      stepRuns: [laneRun(1, { label: "ui", worktree: "parts-ui" })],
    });

    expect(lanesOf(step)).toEqual([
      { worktree: "parts-ui", name: "ui", does: "skill /implement-ui" },
    ]);
  });

  it("names no lane for a step that played in the task's worktree", () => {
    const step = row({
      id: "plan",
      stepRuns: [sessionStepRun(0, { stepId: "plan", sessionId: "s-1" })],
    });

    expect(lanesOf(step)).toEqual([]);
  });
});
