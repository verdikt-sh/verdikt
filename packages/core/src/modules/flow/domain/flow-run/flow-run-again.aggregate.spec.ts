import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const ENDED = new Date("2026-12-01T10:05:00.000Z");
const AGAIN = new Date("2026-12-02T09:00:00.000Z");

function script(id: string, content = "exit 0\n"): SnapshotStep {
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
      content,
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
    notify: null,
  };
}

const PLAN = {
  ...script("plan"),
  foreach: "${{ inputs.variants }}",
} as SnapshotStep;

const OWN_PLAN = {
  ...PLAN,
  variantStep: {
    keep: "artifacts",
    state: [],
    budget: null,
    workspace: "shared",
  },
} as SnapshotStep;

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

const PICK: SnapshotChooseStep = {
  kind: "choose",
  id: "pick",
  variants: "plan",
  question: "Which plan do we keep?",
  judge: null,
  decides: false,
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function snapshotOf(variants: string, steps: SnapshotStep[]): FlowSnapshot {
  return {
    name: "plan-ab",
    argument: "Add billing",
    argumentSecret: false,
    labels: [],
    inputs: [
      { name: "variants", value: variants, type: "list", secret: false },
    ],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
}

const REF = { level: "project", repoPath: "/code/platform", name: "plan-ab" };

function ranThrough(snapshot: FlowSnapshot): FlowRunAggregate {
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
  while (!run.isOver()) {
    const current = run.currentStep();
    if (current === null || !current.isIn("running")) {
      break;
    }
    run.scriptEnded({
      seq: current.seq,
      status: "success",
      outputs: { done: `${current.stepId}-${String(current.seq)}` },
      nextSessionId: null,
      at: ENDED,
    });
  }
  run.saved();
  return run;
}

function again(
  snapshot: FlowSnapshot,
  input: Pick<
    Parameters<typeof FlowRunAggregate.startAgain>[0],
    "kept" | "keptResults" | "index"
  >,
): FlowRunAggregate {
  return FlowRunAggregate.startAgain({
    id: "run-2",
    taskId: "task-1",
    sessionId: null,
    ref: { ...REF, level: "project" },
    source: { kind: "working-tree" },
    snapshot,
    at: AGAIN,
    labels: [],
    ...input,
  });
}

describe("FlowRunAggregate, a run started again from an earlier run", () => {
  const FIRST = snapshotOf("A", [
    script("research"),
    script("review"),
    script("ship"),
  ]);

  it("keeps the leading steps as they ended, and runs again from the first step after them", () => {
    const previous = ranThrough(FIRST);
    const modified = snapshotOf("A", [
      script("research"),
      script("review"),
      script("ship", "echo shipped\n"),
    ]);

    const run = again(modified, {
      kept: previous.steps.filter(({ seq }) => seq < 2),
      keptResults: null,
      index: 2,
    });

    expect(
      run.steps.map(({ id, stepId, status, keptFrom }) => ({
        id,
        stepId,
        status,
        keptFrom,
      })),
    ).toEqual([
      {
        id: "run-2/0",
        stepId: "research",
        status: "success",
        keptFrom: "run-1/0",
      },
      {
        id: "run-2/1",
        stepId: "review",
        status: "success",
        keptFrom: "run-1/1",
      },
      { id: "run-2/2", stepId: "ship", status: "running", keptFrom: null },
    ]);
    expect(run.steps[0]?.outputs).toEqual({ done: "research-0" });
    expect(run.status).toBe("running");
  });

  it("starts from the step asked, and keeps the results of the variants left out of this run", () => {
    const previous = ranThrough(
      snapshotOf('["A","B"]', [script("research"), PLAN, PICK]),
    );
    const kept = previous.steps.find(({ item }) => item?.value === "A");

    const run = again(
      snapshotOf('["A","C"]', [script("research"), PLAN, PICK]),
      {
        kept: previous.steps.filter(({ seq }) => seq < 1),
        keptResults: {
          stepId: "plan",
          items: [
            {
              index: 0,
              value: "A",
              from: kept?.id ?? "",
              outputs: kept?.outputs ?? {},
              startedAt: LAUNCHED,
              endedAt: ENDED,
            },
          ],
        },
        index: 1,
      },
    );

    expect(
      run.steps.map(({ stepId, item, status, keptFrom }) => ({
        stepId,
        item: item?.value ?? null,
        status,
        keptFrom,
      })),
    ).toEqual([
      {
        stepId: "research",
        item: null,
        status: "success",
        keptFrom: "run-1/0",
      },
      { stepId: "plan", item: null, status: "running", keptFrom: null },
      { stepId: "plan", item: "A", status: "success", keptFrom: "run-1/2" },
      { stepId: "plan", item: "C", status: "running", keptFrom: null },
    ]);

    run.scriptEnded({
      seq: 3,
      status: "success",
      outputs: { done: "plan-c" },
      nextSessionId: null,
      at: AGAIN,
    });

    expect(run.currentStep()?.stepId).toBe("pick");
    expect(
      run
        .choiceAt(run.currentStep()?.seq ?? 0)
        ?.variants.map(({ label, outputs }) => ({ label, outputs })),
    ).toEqual([
      { label: "A", outputs: { done: "plan-2" } },
      { label: "C", outputs: { done: "plan-c" } },
    ]);
  });

  it.each([
    { answer: "A", brings: true },
    { answer: "C", brings: false },
  ])(
    "brings earlier work into the worktree only with a kept variant: $answer",
    ({ answer, brings }) => {
      const previous = ranThrough(snapshotOf('["A","B"]', [PLAN, PICK]));
      const kept = previous.steps.find(({ item }) => item?.value === "A");
      const run = again(snapshotOf('["A","C"]', [OWN_PLAN, PICK]), {
        kept: [],
        keptResults: {
          stepId: "plan",
          items: [
            {
              index: 0,
              value: "A",
              from: kept?.id ?? "",
              outputs: kept?.outputs ?? {},
              startedAt: LAUNCHED,
              endedAt: ENDED,
            },
          ],
        },
        index: 0,
      });
      run.variantsReady({
        seq: 0,
        outcome: { kind: "start", commit: "c0" },
        nextSessionId: null,
        at: AGAIN,
      });
      run.scriptEnded({
        seq: 2,
        status: "success",
        outputs: {},
        nextSessionId: null,
        at: AGAIN,
      });
      run.variantSetAside({
        seq: 2,
        outcome: { kind: "set-aside" },
        nextSessionId: null,
        at: AGAIN,
      });
      expect(run.bringsEarlierWork()).toBe(false);

      run.answered({
        seq: run.currentStep()?.seq ?? 0,
        answer,
        fields: {},
        answerer: PERSON,
        nextSessionId: null,
        at: AGAIN,
      });

      expect(run.variantPhase()?.kind).toBe("keeping");
      expect(run.bringsEarlierWork()).toBe(brings);
    },
  );

  it("numbers each run of a flow in its task, in the order they started", () => {
    const first = ranThrough(FIRST);
    const second = again(FIRST, {
      kept: first.steps.filter(({ seq }) => seq < 2),
      keptResults: null,
      index: 2,
    });
    const other = FlowRunAggregate.start({
      id: "run-0",
      taskId: "task-1",
      parent: null,
      sessionId: null,
      ref: { ...REF, level: "project", name: "other" },
      source: { kind: "working-tree" },
      snapshot: { ...FIRST, name: "other" },
      at: LAUNCHED,
    });
    const runs = [other, second, first];

    expect(runs.map((run) => run.numberIn(runs))).toEqual([1, 2, 1]);
    expect(runs.map((run) => run.isOneOfManyIn(runs))).toEqual([
      false,
      true,
      true,
    ]);
    expect(first.nextNumberIn(runs)).toBe(3);
    expect(second.keptFromNumberIn(runs)).toBe(1);
    expect(first.keptFromNumberIn(runs)).toBeNull();
  });

  it("starts a run again after the run it repeats, even within the same millisecond", () => {
    const first = ranThrough(FIRST);

    expect(first.startsAgainAt(LAUNCHED).getTime()).toBe(
      LAUNCHED.getTime() + 1,
    );
    expect(first.startsAgainAt(AGAIN)).toEqual(AGAIN);
  });
});
