import type {
  Session,
  SubFlowRun,
  Task,
  TaskRun,
  TaskRunStep,
} from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  runRowHolding,
  runRowKey,
  sessionRowKey,
  stepRowHolding,
  stepRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  moveSelection,
  toggleTask,
  toTreeRows,
  type TreeRow,
} from "~/features/sidebar/lib/tree-rows";

const expanded = new Set([taskRowKey("f")]);
const RUN = runRowKey("f", "r");
const FINAL = stepRowKey({ taskId: "f", runId: "r", seq: 1 });
const OPEN_PR = sessionRowKey("f", "open-pr");
const CHECK = stepRowKey({ taskId: "f", runId: "child", seq: 1 });

function session(id: string): Session {
  return {
    id,
    title: `Session ${id}`,
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
  };
}

const flowTask: Task = {
  id: "f",
  title: "Task f",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [session("plan"), session("open-pr"), session("other")],
  repoName: "platform",
  branch: null,
  worktree: { status: "ready", path: "/repos/platform", failure: null },
  state: "on",
};

function sub(options: Partial<SubFlowRun> = {}): SubFlowRun {
  return {
    runId: "child",
    flowName: "final",
    status: "running",
    stepIndex: 1,
    stepCount: 2,
    steps: [
      {
        agent: "claude",
        seq: 0,
        stepId: "open-pr",
        round: 0,
        looped: false,
        kept: false,
        status: "success",
        target: { kind: "session", sessionId: "open-pr" },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
      },
      {
        agent: null,
        seq: 1,
        stepId: "check",
        round: 0,
        looped: false,
        kept: false,
        status: "running",
        target: { kind: "step", runId: "child", seq: 1 },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
      },
    ],
    ...options,
  };
}

function finalStep(child: SubFlowRun | null): TaskRunStep {
  return {
    agent: null,
    seq: 1,
    stepId: "final",
    round: 0,
    looped: false,
    kept: false,
    status: child === null ? "running" : child.status,
    target: { kind: "step", runId: "r", seq: 1 },
    item: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    sub: child,
  };
}

function run(child: SubFlowRun | null, options: Partial<TaskRun> = {}) {
  return {
    agent: "claude",
    taskId: "f",
    runId: "r",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stepIndex: 1,
    stepCount: 2,
    outputs: [],
    steps: [
      {
        agent: "claude",
        seq: 0,
        stepId: "plan",
        round: 0,
        looped: false,
        kept: false,
        status: "success",
        target: { kind: "session", sessionId: "plan" },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
        sub: null,
      },
      finalStep(child),
    ],
    ...options,
  } satisfies TaskRun;
}

function keys(rows: readonly TreeRow[]): string[] {
  return rows.map((row) => row.key);
}

function rowOf(rows: readonly TreeRow[], key: string): TreeRow | undefined {
  return rows.find((row) => row.key === key);
}

describe("a flow: step in the sidebar", () => {
  it("lists the sub-steps of its child run under it, at level 4, before the other sessions", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run(sub())] });

    expect(keys(rows)).toEqual([
      "label:tasks",
      "task:f",
      RUN,
      sessionRowKey("f", "plan"),
      FINAL,
      OPEN_PR,
      CHECK,
      sessionRowKey("f", "other"),
      "new-session:f",
    ]);
    expect(rowOf(rows, FINAL)).toMatchObject({
      kind: "step",
      level: 3,
      parent: RUN,
      label: "final · /final",
      expanded: true,
    });
    expect(rowOf(rows, OPEN_PR)).toMatchObject({
      kind: "session",
      level: 4,
      parent: FINAL,
      label: "Session open-pr",
      setSize: 2,
      posInSet: 1,
    });
    expect(rowOf(rows, CHECK)).toMatchObject({
      kind: "step",
      level: 4,
      parent: FINAL,
      runId: "child",
      label: "check",
      expanded: null,
      setSize: 2,
      posInSet: 2,
    });
  });

  it("has nothing to fold on a step that ran no child run", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run(null)] });

    expect(rowOf(rows, FINAL)).toMatchObject({
      label: "final",
      expanded: null,
    });
  });

  it("is open while its child run runs or waits, and folded once it is over", () => {
    const waiting = toTreeRows([flowTask], {
      expanded,
      runs: [run(sub({ status: "waiting" }))],
    });
    const over = toTreeRows([flowTask], {
      expanded,
      runs: [run(sub({ status: "success" }))],
    });

    expect(keys(waiting)).toContain(CHECK);
    expect(rowOf(over, FINAL)).toMatchObject({ expanded: false });
    expect(keys(over)).not.toContain(OPEN_PR);
    expect(keys(over)).not.toContain(CHECK);
  });

  it("stays folded while its child runs once the user folds it", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      folded: new Set([FINAL]),
      runs: [run(sub())],
    });

    expect(rowOf(rows, FINAL)).toMatchObject({ expanded: false });
    expect(keys(rows)).not.toContain(CHECK);
  });

  it("stays open once its child is over when the user unfolds it", () => {
    const rows = toTreeRows([flowTask], {
      expanded: new Set([...expanded, FINAL]),
      runs: [run(sub({ status: "success" }))],
    });

    expect(keys(rows)).toContain(CHECK);
  });

  it("opens, with its run, when a sub-step is the open row", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run(sub({ status: "success" }), { status: "success" })],
      open: CHECK,
    });

    expect(keys(rows)).toEqual(expect.arrayContaining([RUN, FINAL, CHECK]));
  });

  it("finds the run and the flow: step holding a sub-step", () => {
    const runs = [run(sub())];

    expect(runRowHolding(runs, CHECK)).toBe(RUN);
    expect(runRowHolding(runs, OPEN_PR)).toBe(RUN);
    expect(stepRowHolding(runs, OPEN_PR)).toBe(FINAL);
    expect(stepRowHolding(runs, sessionRowKey("f", "plan"))).toBeNull();
    expect(stepRowHolding(runs, null)).toBeNull();
  });

  it("folds on the left arrow, from a sub-step folds its step and selects it, and opens on the right arrow", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run(sub())] });

    expect(moveSelection(rows, { selected: CHECK, key: "ArrowLeft" })).toEqual({
      selected: FINAL,
      expand: null,
      collapse: FINAL,
    });
    expect(moveSelection(rows, { selected: FINAL, key: "ArrowLeft" })).toEqual({
      selected: FINAL,
      expand: null,
      collapse: FINAL,
    });
    const folded = toTreeRows([flowTask], {
      expanded,
      folded: new Set([FINAL]),
      runs: [run(sub())],
    });
    expect(
      moveSelection(folded, { selected: FINAL, key: "ArrowLeft" }),
    ).toEqual({ selected: RUN, expand: null, collapse: RUN });
    expect(
      moveSelection(folded, { selected: FINAL, key: "ArrowRight" }),
    ).toEqual({ selected: FINAL, expand: FINAL, collapse: null });
  });

  it("moves the selection to the step when its chevron folds a selected sub-step", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run(sub())] });
    const final = rowOf(rows, FINAL);
    if (final?.kind !== "step") throw new Error("no flow: step row");

    expect(toggleTask(final, { selected: CHECK, rows })).toEqual({
      selected: FINAL,
      expand: null,
      collapse: FINAL,
    });
    expect(toggleTask(final, { selected: RUN, rows })).toEqual({
      selected: RUN,
      expand: null,
      collapse: FINAL,
    });
  });
});
