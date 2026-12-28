import type {
  Session,
  SubFlowRun,
  Task,
  TaskRun,
  TaskRunStep,
  WorkflowPhase,
} from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { phasesShown, withPhaseRows } from "~/features/sidebar/lib/phase-rows";
import {
  phaseRowKey,
  runRowHolding,
  runRowKey,
  sessionRowKey,
  stepRowHolding,
  stepRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import { moveSelection, toggleTask } from "~/features/sidebar/lib/tree-moves";
import { toTreeRows, type TreeRow } from "~/features/sidebar/lib/tree-rows";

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
    agent: "claude",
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
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "on",
};

function sub(options: Partial<SubFlowRun> = {}): SubFlowRun {
  return {
    runId: "child",
    flowName: "final",
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 2,
    steps: [
      {
        agent: "claude",
        workflow: null,
        seq: 0,
        stepId: "open-pr",
        round: 0,
        looped: false,
        earlierSessionIds: [],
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
        workflow: null,
        seq: 1,
        stepId: "check",
        round: 0,
        looped: false,
        earlierSessionIds: [],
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
    workflow: null,
    seq: 1,
    stepId: "final",
    round: 0,
    looped: false,
    earlierSessionIds: [],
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
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 2,
    outputs: [],
    steps: [
      {
        agent: "claude",
        workflow: null,
        seq: 0,
        stepId: "plan",
        round: 0,
        looped: false,
        earlierSessionIds: [],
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

const PLAN = sessionRowKey("f", "plan");
const VERIFY = phaseRowKey({ taskId: "f", sessionId: "plan", index: 1 });

function phase(index: number, title: string): WorkflowPhase {
  return {
    index,
    title,
    status: "done",
    agents: [{ label: `${title} agent`, status: "done" }],
  };
}

const PHASES = [phase(0, "Explore"), phase(1, "Verify")];

function workflowRun(
  status: TaskRunStep["status"],
  options: Partial<TaskRun> = {},
): TaskRun {
  const base = run(null, options);
  const [plan, final] = base.steps;
  if (plan === undefined || final === undefined) throw new Error("no steps");
  return {
    ...base,
    steps: [{ ...plan, stepId: "deep", workflow: "ship-deep", status }, final],
  };
}

function phasesOf(place: { runId: string; seq: number }) {
  return place.runId === "r" && place.seq === 0 ? PHASES : [];
}

describe("a workflow: step in the sidebar", () => {
  it("folds the phases of its session while the step runs, and has nothing to fold on another session", () => {
    const running = toTreeRows([flowTask], {
      expanded,
      runs: [workflowRun("running")],
    });
    const over = toTreeRows([flowTask], {
      expanded,
      runs: [workflowRun("success")],
    });

    expect(rowOf(running, PLAN)).toMatchObject({
      level: 3,
      expanded: true,
      workflow: { runId: "r", seq: 0, running: true },
    });
    expect(rowOf(over, PLAN)).toMatchObject({
      expanded: false,
      workflow: { runId: "r", seq: 0, running: false },
    });
    expect(
      rowOf(toTreeRows([flowTask], { expanded, runs: [run(null)] }), PLAN),
    ).toMatchObject({ expanded: null, workflow: null });
  });

  it("follows the user who folds or unfolds it", () => {
    const folded = toTreeRows([flowTask], {
      expanded,
      folded: new Set([PLAN]),
      runs: [workflowRun("running")],
    });
    const unfolded = toTreeRows([flowTask], {
      expanded: new Set([...expanded, PLAN]),
      runs: [workflowRun("success")],
    });

    expect(rowOf(folded, PLAN)).toMatchObject({ expanded: false });
    expect(rowOf(unfolded, PLAN)).toMatchObject({ expanded: true });
  });

  it("opens, with its run, when one of its phases is the open row", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [workflowRun("success", { status: "success" })],
      open: VERIFY,
    });

    expect(rowOf(rows, RUN)).toMatchObject({ expanded: true });
    expect(rowOf(rows, PLAN)).toMatchObject({ expanded: true });
    expect(runRowHolding([workflowRun("success")], VERIFY)).toBe(RUN);
  });

  it("has no phases to fold in a sub-flow", () => {
    const child = sub();
    const [openPr, check] = child.steps;
    if (openPr === undefined || check === undefined) throw new Error("none");
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [
        run({
          ...child,
          steps: [
            { ...openPr, workflow: "ship-deep", status: "running" },
            check,
          ],
        }),
      ],
    });

    expect(rowOf(rows, OPEN_PR)).toMatchObject({
      level: 4,
      expanded: null,
      workflow: null,
    });
  });

  it("lists the phases of an open workflow session at level 4, each with its place", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [workflowRun("running")],
    });

    const withPhases = withPhaseRows(rows, phasesOf);

    expect(phasesShown(rows)).toEqual([{ runId: "r", seq: 0, running: true }]);
    expect(keys(withPhases).slice(3, 6)).toEqual([
      PLAN,
      phaseRowKey({ taskId: "f", sessionId: "plan", index: 0 }),
      VERIFY,
    ]);
    expect(rowOf(withPhases, VERIFY)).toMatchObject({
      kind: "phase",
      parent: PLAN,
      level: 4,
      taskId: "f",
      sessionId: "plan",
      phase: PHASES[1],
      setSize: 2,
      posInSet: 2,
    });
  });

  it("lists no phases under a folded workflow session", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [workflowRun("success")],
    });

    expect(phasesShown(rows)).toEqual([]);
    expect(withPhaseRows(rows, phasesOf)).toEqual(rows);
  });

  it("folds from a phase on the left arrow and selects its session, and opens on the right arrow", () => {
    const rows = withPhaseRows(
      toTreeRows([flowTask], { expanded, runs: [workflowRun("running")] }),
      phasesOf,
    );
    const folded = toTreeRows([flowTask], {
      expanded,
      folded: new Set([PLAN]),
      runs: [workflowRun("running")],
    });

    expect(moveSelection(rows, { selected: VERIFY, key: "ArrowLeft" })).toEqual(
      { selected: PLAN, expand: null, collapse: PLAN },
    );
    expect(moveSelection(rows, { selected: PLAN, key: "ArrowLeft" })).toEqual({
      selected: PLAN,
      expand: null,
      collapse: PLAN,
    });
    expect(
      moveSelection(folded, { selected: PLAN, key: "ArrowRight" }),
    ).toEqual({ selected: PLAN, expand: PLAN, collapse: null });
  });

  it("moves the selection to the session when its chevron folds a selected phase", () => {
    const rows = withPhaseRows(
      toTreeRows([flowTask], { expanded, runs: [workflowRun("running")] }),
      phasesOf,
    );
    const plan = rowOf(rows, PLAN);
    if (plan?.kind !== "session") throw new Error("no workflow session row");

    expect(toggleTask(plan, { selected: VERIFY, rows })).toEqual({
      selected: PLAN,
      expand: null,
      collapse: PLAN,
    });
  });
});

const careful: NonNullable<TaskRunStep["variants"]>[number] = {
  label: "careful",
  rank: 1,
  status: "running",
  kept: null,
  skill: null,
  model: null,
  dir: null,
  documents: null,
  seq: 1,
  budget: null,
  budgetReached: false,
  failure: null,
  worktree: null,
};

function waitingSub(status: TaskRunStep["status"] = "suspended") {
  const base = sub({ status: "waiting" });
  return {
    ...base,
    steps: base.steps.map((step) =>
      step.stepId === "check" ? { ...step, status } : step,
    ),
  };
}

function plays(seq: number, sessionId: string): TaskRunStep {
  return {
    ...finalStep(null),
    seq,
    stepId: sessionId,
    target: { kind: "session", sessionId },
  };
}

function cutRows(steps: TaskRunStep[]) {
  return toTreeRows([flowTask], {
    expanded,
    runs: [run(null, { status: "interrupted", steps })],
  });
}

function rowsWith(steps: TaskRunStep[]) {
  return toTreeRows([flowTask], {
    expanded: new Set(),
    runs: [run(null, { steps })],
  });
}

function attentionAt(rows: readonly TreeRow[], key: string) {
  const row = rowOf(rows, key);
  if (row?.kind === "task") return row.steps;
  if (row !== undefined && "attention" in row) return row.attention;
  throw new Error(`no row ${key} that carries attention`);
}

describe("a step that needs you deep in a run", () => {
  it("counts on the task row when the task is folded", () => {
    const [, row] = toTreeRows([flowTask], {
      expanded: new Set(),
      runs: [run(waitingSub())],
    });

    expect(row).toMatchObject({ kind: "task", steps: { steps: 1 } });
  });

  it("counts a step that stands still for want of the outputs of a skipped step", () => {
    const [, row] = toTreeRows([flowTask], {
      expanded: new Set(),
      runs: [run(null, { stop: { kind: "needs", steps: ["check"] } })],
    });

    expect(row).toMatchObject({
      kind: "task",
      steps: { steps: 1, failed: false },
    });
  });

  it("counts on the folded run row, and on nothing once the run is open", () => {
    const folded = toTreeRows([flowTask], {
      expanded,
      folded: new Set([RUN]),
      runs: [run(waitingSub())],
    });
    const open = toTreeRows([flowTask], {
      expanded,
      runs: [run(waitingSub())],
    });

    expect(attentionAt(folded, RUN)).toMatchObject({ steps: 1 });
    expect(attentionAt(open, RUN)).toBeNull();
    expect(attentionAt(open, FINAL)).toBeNull();
  });

  it("counts on the folded flow: step, with the sessions of its child run", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      folded: new Set([FINAL]),
      runs: [run(waitingSub())],
    });

    expect(attentionAt(rows, FINAL)).toMatchObject({
      steps: 1,
      failed: false,
      sessions: [{ id: "open-pr" }],
    });
  });

  it("counts on the variant whose child run waits", () => {
    const step = {
      ...finalStep(waitingSub()),
      stepId: "try",
      variants: [careful],
    };
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run(null, { steps: [step] })],
    });

    expect(attentionAt(rows, FINAL)).toMatchObject({ steps: 1 });
  });

  it("marks a failed sub-step on the task and the folded run while the run goes on, never once it is over", () => {
    const failed = run(waitingSub("failed"));
    const on = toTreeRows([flowTask], {
      expanded,
      folded: new Set([RUN]),
      runs: [failed],
    });
    const over = toTreeRows([flowTask], {
      expanded,
      folded: new Set([RUN]),
      runs: [{ ...failed, status: "canceled" }],
    });

    expect(attentionAt(on, "task:f")).toMatchObject({ failed: true });
    expect(attentionAt(on, RUN)).toMatchObject({ failed: true });
    expect(attentionAt(over, "task:f")).toMatchObject({ failed: false });
    expect(attentionAt(over, RUN)).toMatchObject({ failed: false });
  });

  it("marks nothing for a failure the run went past", () => {
    const check = {
      ...finalStep(null),
      stepId: "check",
      status: "failed" as const,
    };
    const fix = {
      ...finalStep(null),
      seq: check.seq + 1,
      stepId: "fix",
      status: "running" as const,
    };
    expect(attentionAt(rowsWith([check]), "task:f")).toMatchObject({
      failed: true,
    });
    expect(attentionAt(rowsWith([check, fix]), "task:f")).toMatchObject({
      failed: false,
    });
  });

  it("tells the sessions the run went past, and every one once it is over", () => {
    const pastOf = (
      status: TaskRun["status"],
      steps = [plays(1, "plan"), plays(2, "open-pr")],
    ) =>
      attentionAt(
        toTreeRows([flowTask], {
          expanded: new Set(),
          runs: [run(null, { steps, status })],
        }),
        "task:f",
      );

    expect(pastOf("running")).toMatchObject({ past: ["plan"] });
    expect(pastOf("success")).toMatchObject({ past: ["plan", "open-pr"] });
    expect(
      pastOf("running", [plays(1, "plan"), plays(2, "plan")]),
    ).toMatchObject({ past: [] });
  });

  it("marks a step, and the variants, that were cut while they ran", () => {
    const step = { ...finalStep(null), status: "interrupted" as const };
    const deep = { ...careful, label: "deep", rank: 2, seq: 2 };
    const variants = [careful, deep];
    const cut = [1, 2].map((seq) => ({
      ...step,
      seq,
      stepId: "try",
      target: { kind: "step" as const, runId: "r", seq },
      variants,
    }));

    expect(attentionAt(cutRows([step]), "task:f")).toMatchObject({
      failed: true,
    });
    expect(attentionAt(cutRows(cut), "task:f")).toMatchObject({ failed: true });
    expect(
      cutRows(cut)
        .filter((row) => row.kind === "variant")
        .map(({ attention }) => attention.failed),
    ).toEqual([true, true]);
  });

  it("says a step that failed at the limit of its loop waits for the user, not that it failed", () => {
    const check = {
      ...finalStep(null),
      seq: 2,
      stepId: "check",
      status: "failed" as const,
    };
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [
        run(null, {
          status: "waiting",
          stop: { kind: "limit", max: 1, target: "fix" },
          steps: [{ ...check, seq: 1 }, check],
        }),
      ],
    });

    expect(attentionAt(rows, "task:f")).toMatchObject({
      steps: 1,
      failed: false,
    });
    expect(
      rows.flatMap((row) => (row.kind === "step" ? [row.step.status] : [])),
    ).toEqual(["failed", "waiting"]);
  });

  it("marks a variant stopped at its budget like a failure, once its run stands still on it", () => {
    const step = {
      ...finalStep(null),
      stepId: "try",
      variants: [{ ...careful, budgetReached: true }],
    };
    const [, row] = toTreeRows([flowTask], {
      expanded: new Set(),
      runs: [run(null, { steps: [step], stop: { kind: "failed" } })],
    });

    expect(row).toMatchObject({ steps: { failed: true } });
  });

  it("marks the variant that failed or reached its budget and the line of its step once the run stands still on them, never the variants beside it nor one set aside", () => {
    const deep = { ...careful, label: "deep", rank: 2, seq: 2 };
    const terse = { ...careful, label: "terse", rank: 3, seq: 3 };
    const marksOf = (
      over: Partial<typeof deep>,
      stop: TaskRun["stop"] = { kind: "failed" },
    ) => {
      const variants = [careful, { ...deep, ...over }, terse];
      const steps = [1, 2, 3].map((seq) => ({
        ...finalStep(null),
        seq,
        stepId: "try",
        target: { kind: "step" as const, runId: "r", seq },
        variants,
      }));
      return toTreeRows([flowTask], {
        expanded,
        runs: [run(null, { steps, stop })],
      })
        .filter((row) => row.kind === "variants" || row.kind === "variant")
        .map(({ label, attention }) => ({ label, failed: attention.failed }));
    };

    const marked = [
      { label: "try · 3 variants", failed: true },
      { label: "careful", failed: false },
      { label: "deep", failed: true },
      { label: "terse", failed: false },
    ];
    expect(marksOf({ budgetReached: true })).toEqual(marked);
    expect(marksOf({ status: "failed" })).toEqual(marked);
    expect(marksOf({}).filter(({ failed }) => failed)).toEqual([]);
    expect(
      marksOf({ status: "failed" }, null).filter(({ failed }) => failed),
    ).toEqual([]);
  });

  it("marks the line of a step none of whose variants could start", () => {
    const unstarted = { ...careful, status: null, seq: null };
    const step = {
      ...finalStep(null),
      stepId: "try",
      status: "failed" as const,
      variants: [
        { ...unstarted, failure: "No worktree." },
        { ...unstarted, label: "deep", rank: 2 },
      ],
    };
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run(null, { steps: [step] })],
    }).filter((row) => row.kind === "variants" || row.kind === "variant");

    expect(rows).toMatchObject([
      { label: "try · 2 variants", attention: { failed: true } },
      { label: "careful", mark: "failed" },
      { label: "deep", mark: "queued" },
    ]);
  });

  it("marks a variant by what the sub-flow it plays waits for", () => {
    const paused = sub({
      status: "waiting",
      stop: { kind: "paused" },
      paused: true,
    });
    const step = {
      ...finalStep(paused),
      status: "running" as const,
      stepId: "try",
      variants: [careful],
    };
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run(null, { steps: [step] })],
    });

    expect(rows.find(({ kind }) => kind === "variant")).toMatchObject({
      mark: "paused",
    });
  });

  it("counts nothing for a step kept from an earlier run", () => {
    const kept = {
      ...finalStep(waitingSub("failed")),
      kept: true,
      status: "suspended" as const,
    };
    const [, row] = toTreeRows([flowTask], {
      expanded: new Set(),
      runs: [run(null, { steps: [kept] })],
    });

    expect(row).toMatchObject({ steps: { steps: 0, failed: false } });
  });
});
