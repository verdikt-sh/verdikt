import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotOutput,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const PLANNED = new Date("2026-12-01T10:05:00.000Z");
const ANSWERED = new Date("2026-12-01T10:09:00.000Z");

function output(key: string): SnapshotOutput {
  return {
    key,
    type: "text",
    required: false,
    secret: false,
    refresh: null,
    show: true,
  };
}

function script(id: string, keys: string[]): SnapshotStep {
  return {
    kind: "script",
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root: "/code/platform",
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content: "exit 0\n",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: keys.length === 0 ? null : keys.map(output),
    route: null,
    secrets: [],
    notify: null,
  };
}

const PLAN: SnapshotStep = {
  ...script("plan", ["plan"]),
  foreach: "A\nB",
} as SnapshotStep;

const JUDGE = script("judge", ["choice", "reasons"]);

const SHIP = script("ship", []);

const PICK: SnapshotChooseStep = {
  kind: "choose",
  id: "pick",
  variants: "plan",
  question: "Which plan do we keep?",
  judge: { step: "judge", key: null },
  decides: false,
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "plan-ab",
    argument: "",
    argumentSecret: false,
    labels: [],
    inputs: [],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: null,
    ref: { level: "project", repoPath: "/code/platform", name: "plan-ab" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function judged(choice: string, ...steps: SnapshotStep[]): FlowRunAggregate {
  const run = launched(PLAN, JUDGE, ...steps);
  for (const [seq, plan] of [
    [1, "plan-a.md"],
    [2, "plan-b.md"],
  ] as const) {
    run.scriptEnded({
      seq,
      status: "success",
      outputs: { plan },
      nextSessionId: null,
      at: PLANNED,
    });
  }
  run.scriptEnded({
    seq: 3,
    status: "success",
    outputs: { choice, reasons: "Shorter." },
    nextSessionId: "session-next",
    at: PLANNED,
  });
  return run;
}

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

describe("FlowRunAggregate, a choose step that asks a person", () => {
  it("suspends the run on it, and offers the variants in the judge's order", () => {
    const run = judged("B", PICK, SHIP);

    expect(run.status).toBe("suspended");
    expect(run.currentStep()?.stepId).toBe("pick");
    const choice = run.choiceAt(4);
    expect(choice?.variants.map(({ label }) => label)).toEqual(["B", "A"]);
    expect(choice?.suggested).toBe("B");
    expect(choice?.reasons).toEqual(["Shorter."]);
  });

  it("times each variant to the millisecond, from its last start", () => {
    const run = launched(PLAN, PICK, SHIP);
    const ended = ({
      seq,
      status,
      at,
    }: {
      seq: number;
      status: "success" | "failed";
      at: string;
    }) =>
      run.scriptEnded({
        seq,
        status,
        outputs: status === "success" ? { plan: `plan-${String(seq)}.md` } : {},
        nextSessionId: null,
        at: new Date(at),
      });
    ended({ seq: 1, status: "success", at: "2026-12-01T10:00:42.500Z" });
    ended({ seq: 2, status: "failed", at: "2026-12-01T10:05:00.000Z" });
    run.rerun({
      seq: 2,
      sessionId: null,
      at: new Date("2026-12-01T11:00:00.000Z"),
    });
    ended({ seq: 2, status: "success", at: "2026-12-01T11:01:30.000Z" });

    expect(
      run
        .choiceAt(3)
        ?.variants.map(({ label, durationMs }) => [label, durationMs]),
    ).toEqual([
      ["A", 42_500],
      ["B", 90_000],
    ]);
  });

  it("times a variant at zero when the clock stepped back while it ran", () => {
    const run = launched(PLAN, PICK, SHIP);
    for (const seq of [1, 2]) {
      run.scriptEnded({
        seq,
        status: "success",
        outputs: { plan: `plan-${String(seq)}.md` },
        nextSessionId: null,
        at: new Date("2026-12-01T09:59:00.000Z"),
      });
    }

    expect(
      run.choiceAt(3)?.variants.map(({ durationMs }) => durationMs),
    ).toEqual([0, 0]);
  });

  it("names the agent of each variant a skill step played, and none for a script's", () => {
    const draft: SnapshotStep = {
      kind: "skill",
      mcp: [],
      tools: [],
      agent: "codex",
      notify: null,
      confirm: false,
      id: "plan",
      skill: "plan",
      args: null,
      transition: "goes-on",
      model: "default",
      effort: "high",
      session: "new",
      foreach: "A\nB",
      variantStep: null,
      outputs: [output("plan")],
      route: null,
    };
    const played = launched(draft, JUDGE, PICK, SHIP);
    for (const seq of [1, 2]) {
      played.recordOutput({
        seq,
        output: { key: "plan", value: `plan-${String(seq)}.md` },
        at: PLANNED,
      });
      played.advance({ fromSeq: seq, nextSessionId: null, at: PLANNED });
    }
    played.scriptEnded({
      seq: 3,
      status: "success",
      outputs: { choice: "A", reasons: "Shorter." },
      nextSessionId: null,
      at: PLANNED,
    });

    expect(
      played.choiceAt(4)?.variants.map(({ label, agent }) => [label, agent]),
    ).toEqual([
      ["A", "codex"],
      ["B", "codex"],
    ]);
    expect(
      judged("B", PICK, SHIP)
        .choiceAt(4)
        ?.variants.map(({ agent }) => agent),
    ).toEqual([null, null]);
  });

  it("names the sub-flow and its step count of each variant a flow step played, and none for a skill's or a script's", () => {
    const tryStep: SnapshotStep = {
      kind: "flow",
      variantStep: null,
      id: "plan",
      flow: {
        ref: {
          level: "project",
          repoPath: "/code/platform",
          name: "ship-careful",
        },
        source: { kind: "working-tree" },
        inputs: [],
        skillVersions: [],
        toolTrust: null,
        requires: [],
        steps: [
          script("research", []) as FrozenStep,
          script("plan", []) as FrozenStep,
          script("implement", []) as FrozenStep,
          script("review", []) as FrozenStep,
        ],
      },
      argument: null,
      transition: "goes-on",
      foreach: "A\nB",
      outputs: null,
      route: null,
      notify: null,
    };
    const played = launched(tryStep, JUDGE, PICK, SHIP);
    for (const seq of [1, 2]) {
      played.childEnded({
        seq,
        status: "success",
        outputs: { plan: `plan-${String(seq)}.md` },
        nextSessionId: null,
        at: PLANNED,
      });
    }
    played.scriptEnded({
      seq: 3,
      status: "success",
      outputs: { choice: "B", reasons: "Shorter." },
      nextSessionId: null,
      at: PLANNED,
    });

    expect(played.choiceAt(4)?.variants).toMatchObject([
      {
        label: "B",
        kind: "flow",
        agent: null,
        flow: "ship-careful",
        stepCount: 4,
      },
      {
        label: "A",
        kind: "flow",
        agent: null,
        flow: "ship-careful",
        stepCount: 4,
      },
    ]);
    expect(
      judged("B", PICK, SHIP)
        .choiceAt(4)
        ?.variants.map(({ kind, flow, stepCount }) => [kind, flow, stepCount]),
    ).toEqual([
      ["script", null, null],
      ["script", null, null],
    ]);
  });

  it("keeps the variant answered: its outputs and its label become the step's, and who answered is recorded", () => {
    const run = judged("B", PICK, SHIP);

    const gone = run.answered({
      seq: 4,
      answer: "A",
      fields: {},
      answerer: { ...PERSON, note: "A is safer" },
      nextSessionId: null,
      at: ANSWERED,
    });

    expect(gone.kind).toBe("next");
    expect(run.stepAt(4)?.status).toBe("success");
    expect(run.stepAt(4)?.outputs).toEqual({
      plan: "plan-a.md",
      outcome: "A",
    });
    expect(run.stepAt(4)?.answer).toEqual({
      ...PERSON,
      note: "A is safer",
      at: ANSWERED,
    });
    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("ignores a label that is not a variant, and fields", () => {
    const run = judged("B", PICK, SHIP);

    for (const [answer, fields] of [
      ["C", {}],
      ["A", { note: "x" }],
    ] as const) {
      expect(
        run.answered({
          seq: 4,
          answer,
          fields,
          answerer: PERSON,
          nextSessionId: null,
          at: ANSWERED,
        }),
      ).toEqual({ kind: "ignored" });
    }
    expect(run.status).toBe("suspended");
  });

  it("records that its notify script failed, and still waits for an answer", () => {
    const run = judged("B", PICK, SHIP);

    expect(run.notifyFailed(4, ANSWERED)).toBe(true);
    expect(run.stepAt(4)?.notifyFailedAt).toEqual(ANSWERED);
    expect(run.status).toBe("suspended");
    expect(run.notifyFailed(3, ANSWERED)).toBe(false);
  });
});

describe("FlowRunAggregate, a choose step whose judge decides alone", () => {
  const DECIDES: SnapshotChooseStep = {
    ...PICK,
    question: null,
    decides: true,
  };

  it("keeps the judge's choice at once, recorded as answered by the judge step", () => {
    const run = judged("B", DECIDES, SHIP);

    expect(run.stepAt(4)?.status).toBe("success");
    expect(run.stepAt(4)?.outputs).toEqual({
      plan: "plan-b.md",
      outcome: "B",
    });
    expect(run.stepAt(4)?.answer).toEqual({
      kind: "step",
      by: "judge",
      via: null,
      note: null,
      script: null,
      at: PLANNED,
    });
    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("hands the next skill step the session it was given", () => {
    const review: SnapshotStep = {
      kind: "skill",
      mcp: [],
      tools: [],
      agent: null,
      confirm: false,
      foreach: null,
      variantStep: null,
      id: "review",
      skill: "review",
      args: null,
      transition: "goes-on",
      model: "opus",
      effort: "high",
      session: "new",
      outputs: null,
      route: null,
      notify: null,
    };
    const run = judged("A", DECIDES, review);

    expect(run.stepAt(4)?.sessionId).toBeNull();
    expect(run.currentStep()?.stepId).toBe("review");
    expect(run.currentStep()?.sessionId).toBe("session-next");
  });

  it("fails the step, and holds the run, when the judge names no variant", () => {
    const run = judged("C", DECIDES, SHIP);

    expect(run.stepAt(4)?.status).toBe("failed");
    expect(run.status).toBe("waiting");
    expect(run.path().stop()?.kind).toBe("failed");
  });

  it("stops on the judge's choice again on Retry, as it names no variant still", () => {
    const run = judged("C", DECIDES, SHIP);
    const seq = run.currentStep()?.seq ?? 0;

    run.rerun({ seq, sessionId: null, at: ANSWERED });

    expect(run.status).toBe("waiting");
    expect(run.currentStep()).toMatchObject({
      stepId: "pick",
      status: "failed",
    });
    expect(run.path().stop()?.kind).toBe("failed");
  });
});

describe("FlowRunAggregate, an answer's provenance on a confirm: true step", () => {
  it("records who approved it", () => {
    const run = launched({ ...SHIP, confirm: true } as SnapshotStep);
    const slack = {
      kind: "script" as const,
      by: "Sam",
      via: "Slack",
      note: null,
      script: "scripts/slack-approve.sh",
    };

    expect(
      run.approved({ seq: 0, sessionId: null, answerer: slack, at: ANSWERED }),
    ).toBe(true);
    expect(run.stepAt(0)?.answer).toEqual({ ...slack, at: ANSWERED });
  });
});
