import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ENDED = new Date("2026-12-01T10:09:00.000Z");
const LATER = new Date("2026-12-01T10:12:00.000Z");

function script(id: string): FrozenStep {
  return {
    kind: "script",
    variantStep: null,
    notify: null,
    confirm: false,
    foreach: null,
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
    outputs: null,
    route: null,
    secrets: [],
  };
}

function flowStep(id: string, foreach: string | null = null): SnapshotStep {
  return {
    kind: "flow",
    variantStep: null,
    id,
    flow: {
      ref: { level: "project", repoPath: "/code/platform", name: id },
      source: { kind: "working-tree" },
      inputs: [],
      skillVersions: [],
      toolTrust: null,
      requires: [],
      steps: [script("tag")],
    },
    argument: null,
    transition: "goes-on",
    foreach,
    outputs: null,
    route: null,
    notify: null,
  };
}

function snapshotOf(steps: SnapshotStep[]): FlowSnapshot {
  return {
    name: "ship",
    argument: "v2",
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
}

function onFinal(): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: null,
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot: snapshotOf([script("build"), flowStep("final"), script("tell")]),
    at: LAUNCHED,
  });
  run.scriptEnded({
    seq: 0,
    status: "success",
    nextSessionId: null,
    outputs: {},
    at: HANDED,
  });
  run.saved();
  return run;
}

function childOf(
  { id, seq }: { id: string; seq: number },
  at: Date,
): FlowRunAggregate {
  return FlowRunAggregate.start({
    id,
    taskId: "task-1",
    parent: { runId: "run-1", seq },
    sessionId: null,
    ref: { level: "project", repoPath: "/code/platform", name: "final" },
    source: { kind: "working-tree" },
    snapshot: snapshotOf([script("tag")]),
    at,
  });
}

function failedOnFinal(): FlowRunAggregate {
  const run = onFinal();
  run.childEnded({
    seq: 1,
    status: "failed",
    nextSessionId: null,
    outputs: {},
    at: ENDED,
  });
  run.saved();
  return run;
}

describe("FlowRunAggregate, on a flow step whose child run ends", () => {
  it("enters a flow step without a session, running until its child run ends", () => {
    const run = onFinal();

    expect(run.stepAt(1)).toMatchObject({
      stepId: "final",
      sessionId: null,
      status: "running",
    });
    expect(run.parent()).toBeNull();
  });

  it("records the outputs of a child run that succeeds and goes on to the step below", () => {
    const run = onFinal();

    const ended = run.childEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: { tag: "v2.0.0" },
      at: ENDED,
    });

    expect(ended).toMatchObject({ kind: "next", step: { stepId: "tell" } });
    expect(run.stepAt(1)).toMatchObject({
      status: "success",
      outputs: { tag: "v2.0.0" },
      endedAt: ENDED,
    });
    expect(run.runs().outputsBefore(2)).toMatchObject({
      final: { outputs: { tag: "v2.0.0" } },
    });
  });

  it("fails the flow step of a child run that fails, and the run waits", () => {
    const failed = failedOnFinal();

    expect(failed.status).toBe("waiting");
    expect(failed.stepAt(1)).toMatchObject({ status: "failed" });
  });

  it("runs a failed flow step again in the same step run, or skips it to the step below", () => {
    const rerun = failedOnFinal();
    const skipped = failedOnFinal();

    expect(rerun.rerun({ seq: 1, sessionId: null, at: LATER })?.seq).toBe(1);
    expect(rerun.stepAt(1)).toMatchObject({
      status: "running",
      attempt: 1,
      lastStartedAt: LATER,
    });
    expect(
      rerun.childEnded({
        seq: 1,
        status: "success",
        nextSessionId: null,
        outputs: {},
        at: LATER,
      }),
    ).toMatchObject({ kind: "next" });
    expect(
      skipped.skip({ seq: 1, nextSessionId: null, at: LATER }),
    ).toMatchObject({ kind: "next", step: { stepId: "tell" } });
  });

  it("waits on a child run only on its running flow step, while it is not over", () => {
    const run = onFinal();
    const stopped = onFinal();
    stopped.cancel(LATER);

    expect(run.waitsOnChild(1)).toBe(true);
    expect(run.waitsOnChild(0)).toBe(false);
    expect(failedOnFinal().waitsOnChild(1)).toBe(false);
    expect(stopped.waitsOnChild(1)).toBe(false);
  });

  it("ignores the end of a child run twice, on another step, or once the run is over", () => {
    const run = onFinal();
    const end = {
      seq: 1,
      status: "success" as const,
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    };
    run.childEnded(end);
    const stopped = onFinal();
    stopped.cancel(LATER);

    expect(run.childEnded(end)).toEqual({ kind: "ignored" });
    expect(run.childEnded({ ...end, seq: 0 })).toEqual({ kind: "ignored" });
    expect(run.childEnded({ ...end, seq: 2 })).toEqual({ kind: "ignored" });
    expect(stopped.childEnded(end)).toEqual({ kind: "ignored" });
  });

  it("finds the child run of a flow step: the latest one started for that step since it was last rerun", () => {
    const subFlows = new SubFlowDomainService(new FlowReferenceDomainService());
    const run = onFinal();
    const first = childOf({ id: "run-2", seq: 1 }, HANDED);
    const again = childOf({ id: "run-4", seq: 1 }, LATER);
    const other = childOf({ id: "run-3", seq: 2 }, ENDED);
    const childAt = (seq: number, children: FlowRunAggregate[]) =>
      subFlows.childOf({ runId: run.id, step: run.stepAt(seq) }, children);

    expect(childAt(1, [first, other])?.id).toBe("run-2");
    expect(childAt(1, [again, first, other])?.id).toBe("run-4");
    expect(childAt(0, [first, again, other])).toBeNull();

    const rerun = failedOnFinal();
    rerun.rerun({ seq: 1, sessionId: null, at: ENDED });
    const step = rerun.stepAt(1);
    expect(subFlows.childOf({ runId: rerun.id, step }, [first])).toBeNull();
    expect(
      subFlows.childOf({ runId: rerun.id, step }, [first, again])?.id,
    ).toBe("run-4");
  });

  it("tells which attempt of its step started each child run", () => {
    const subFlows = new SubFlowDomainService(new FlowReferenceDomainService());
    const second = new Date(LATER.getTime() + 60_000);
    const third = new Date(LATER.getTime() + 120_000);
    const run = failedOnFinal();
    run.rerun({ seq: 1, sessionId: null, at: second });
    run.childEnded({
      seq: 1,
      status: "failed",
      failure: null,
      nextSessionId: null,
      outputs: {},
      at: third,
    });
    run.rerun({ seq: 1, sessionId: null, at: third });
    const children = [HANDED, second, third].map((at, index) =>
      childOf({ id: `child-${String(index)}`, seq: 1 }, at),
    );

    expect(children.map((child) => subFlows.startedBy(child, [run]))).toEqual([
      { runId: "run-1", seq: 1, attempt: 0 },
      { runId: "run-1", seq: 1, attempt: 1 },
      { runId: "run-1", seq: 1, attempt: 2 },
    ]);
    expect(subFlows.startedBy(run, [run])).toBeNull();
  });

  it("keeps the parent of a child run", () => {
    const child = FlowRunAggregate.start({
      id: "run-2",
      taskId: "task-1",
      parent: { runId: "run-1", seq: 1 },
      sessionId: null,
      ref: { level: "project", repoPath: "/code/platform", name: "final" },
      source: { kind: "working-tree" },
      snapshot: snapshotOf([script("tag")]),
      at: LAUNCHED,
    });

    expect(child.parent()).toEqual({ runId: "run-1", seq: 1 });
  });
});

function onVariants(): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: null,
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot: {
      ...snapshotOf([
        flowStep("try", "${{ inputs.variants }}"),
        script("tell"),
      ]),
      inputs: [
        {
          name: "variants",
          value: "careful\ndeep\nterse",
          type: "text",
          secret: false,
        },
      ],
    },
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

describe("FlowRunAggregate, on the items of a flow step", () => {
  it("waits on one child run per item, one after the other, then collects an array per output", () => {
    const run = onVariants();

    expect(run.stepAt(0)).toMatchObject({ stepId: "try", status: "running" });
    expect(run.currentStep()).toMatchObject({
      seq: 1,
      parentSeq: 0,
      sessionId: null,
      item: { index: 0, value: "careful" },
    });
    const first = run.childEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: { score: "86" },
      at: HANDED,
    });
    expect(first).toMatchObject({
      kind: "next",
      step: { seq: 2, item: { index: 1, value: "deep" } },
    });
    run.childEnded({
      seq: 2,
      status: "success",
      nextSessionId: null,
      outputs: { score: "74" },
      at: HANDED,
    });
    const last = run.childEnded({
      seq: 3,
      status: "success",
      nextSessionId: null,
      outputs: { score: "61", note: "short" },
      at: ENDED,
    });

    expect(last).toMatchObject({ kind: "next", step: { stepId: "tell" } });
    expect(run.stepAt(0)).toMatchObject({
      status: "success",
      outputs: { score: '["86","74","61"]', note: '[null,null,"short"]' },
    });
  });

  it("fails the step at an item whose child run fails, the first or a later one, and plays no item after it", () => {
    const failed = onVariants();
    const onSecond = onVariants();

    failed.childEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });
    onSecond.childEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: HANDED,
    });
    onSecond.childEnded({
      seq: 2,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(failed.status).toBe("waiting");
    expect(failed.stepAt(0)).toMatchObject({ status: "failed" });
    expect(failed.stepAt(1)).toMatchObject({ status: "failed" });
    expect(failed.stepAt(2)).toBeNull();
    expect(onSecond.status).toBe("waiting");
    expect(onSecond.stepAt(2)).toMatchObject({ status: "failed" });
    expect(onSecond.stepAt(3)).toBeNull();
  });

  it("ignores the end of a child run on the step that holds the items", () => {
    const run = onVariants();

    expect(
      run.childEnded({
        seq: 0,
        status: "success",
        nextSessionId: null,
        outputs: {},
        at: HANDED,
      }),
    ).toEqual({ kind: "ignored" });
  });
});
