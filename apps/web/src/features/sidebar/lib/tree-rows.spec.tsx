import type { Session, Task, TaskRun } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  runRowKey,
  sessionRowKey,
  stepRowKey,
  taskRowKey,
  variantsRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  dropLine,
  dropTarget,
  reorderTasks,
  undoMove,
} from "~/features/sidebar/lib/tree-drop";
import {
  isArrowKey,
  moveSelection,
  toggleTask,
} from "~/features/sidebar/lib/tree-moves";
import {
  rowHeight,
  targetOf,
  toTreeRows,
  type TreeRow,
} from "~/features/sidebar/lib/tree-rows";
import { variantsRowHolding } from "~/features/sidebar/lib/variant-rows";
import { tasksInSidebarOrder } from "~/lib/sidebar-sections";

function session(id: string, status: Session["status"] = "idle"): Session {
  return {
    id,
    title: `Session ${id}`,
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function task(id: string, options: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [session(`${id}1`)],
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
    ...options,
  };
}

const TASKS: Task[] = [
  task("p", { pinned: true, sessions: [session("p1"), session("p2")] }),
  task("q", { pinned: true }),
  task("a", { sessions: [session("a1", "working"), session("a2")] }),
  task("b"),
  task("c"),
];

function keys(rows: readonly TreeRow[]): string[] {
  return rows.map((row) => row.key);
}

function topOf(rows: readonly TreeRow[], key: string): number {
  const at = rows.findIndex((row) => row.key === key);
  return rows.slice(0, at).reduce((sum, row) => sum + rowHeight(row), 0);
}

function taskRow(rows: readonly TreeRow[], key: string) {
  const row = rows.find((candidate) => candidate.key === key);
  if (row?.kind !== "task") throw new Error(`no task row ${key}`);
  return row;
}

function ids(tasks: readonly Task[]): string[] {
  return tasks.map((kept) => kept.id);
}

function keptStep(seq: number, stepId: string) {
  return {
    seq,
    stepId,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: true,
    status: "success" as const,
    target: { kind: "step" as const, runId: "r2", seq },
    item: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    agent: null,
    variants: null,
    keepFailure: null,
    workflow: null,
    sub: null,
  };
}

describe("toTreeRows", () => {
  it("lists Pinned then Tasks, each task folded until it is expanded", () => {
    expect(keys(toTreeRows(TASKS, { expanded: new Set() }))).toEqual([
      "label:pinned",
      "task:p",
      "task:q",
      "label:tasks",
      "task:a",
      "task:b",
      "task:c",
    ]);
  });

  it("lists the sessions of an expanded task under it, keyed by task and session, then New session", () => {
    const rows = toTreeRows(TASKS, { expanded: new Set(["task:a"]) });

    expect(keys(rows).slice(4, 9)).toEqual([
      "task:a",
      "session:a/a1",
      "session:a/a2",
      "new-session:a",
      "task:b",
    ]);
    expect(rows[4]).toMatchObject({ kind: "task", expanded: true });
    expect(rows[5]).toMatchObject({ kind: "session", taskId: "a" });
    expect(rows[7]).toMatchObject({
      kind: "new-session",
      taskId: "a",
      standalone: false,
    });
  });

  it("says which sessions sit under a task that is off", () => {
    const rows = toTreeRows([task("a", { state: "off" }), task("b")], {
      expanded: new Set(["task:a", "task:b"]),
    });

    expect(rows.slice(1, 4)).toMatchObject([
      { kind: "task", off: true },
      { kind: "session", taskOff: true },
      { kind: "new-session" },
    ]);
    expect(rows.slice(4)).toMatchObject([
      { kind: "task", off: false },
      { kind: "session", taskOff: false },
      { kind: "new-session" },
    ]);
  });

  it("offers New session under an expanded task with no session, and never under a folded one", () => {
    const rows = toTreeRows([task("a", { sessions: [] }), task("b")], {
      expanded: new Set(["task:a"]),
    });

    expect(keys(rows)).toEqual([
      "label:tasks",
      "task:a",
      "new-session:a",
      "task:b",
    ]);
  });

  it("counts tasks within their section and sessions within their task", () => {
    const rows = toTreeRows(TASKS, { expanded: new Set(["task:p"]) });
    const places = rows.flatMap((row) =>
      row.kind === "label" || row.kind === "group"
        ? []
        : [[row.key, row.setSize, row.posInSet]],
    );

    expect(places).toEqual([
      ["task:p", 2, 1],
      ["session:p/p1", 3, 1],
      ["session:p/p2", 3, 2],
      ["new-session:p", 3, 3],
      ["task:q", 2, 2],
      ["task:a", 3, 1],
      ["task:b", 3, 2],
      ["task:c", 3, 3],
    ]);
  });

  it("leaves out the label of an empty section, and gives nothing for no task", () => {
    expect(keys(toTreeRows([task("a")], { expanded: new Set() }))).toEqual([
      "label:tasks",
      "task:a",
    ]);
    expect(toTreeRows([], { expanded: new Set() })).toEqual([]);
  });

  it("gives labels 30 pixels and tasks and sessions 28", () => {
    const rows = toTreeRows(TASKS, { expanded: new Set(["task:p"]) });

    expect(rows.slice(0, 3).map(rowHeight)).toEqual([30, 28, 28]);
  });
});

function run(options: Partial<TaskRun> = {}): TaskRun {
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
    stepIndex: 2,
    stepCount: 4,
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
        variants: null,
        keepFailure: null,
        status: "success",
        target: { kind: "session", sessionId: "f1" },
        item: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        sub: null,
      },
      {
        agent: null,
        workflow: null,
        seq: 1,
        stepId: "tests",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        variants: null,
        keepFailure: null,
        status: "success",
        target: { kind: "step", runId: "r", seq: 1 },
        item: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        sub: null,
      },
      {
        agent: "claude",
        workflow: null,
        seq: 2,
        stepId: "review",
        round: 1,
        looped: true,
        earlierSessionIds: [],
        kept: false,
        variants: null,
        keepFailure: null,
        status: "running",
        target: { kind: "session", sessionId: "f2" },
        item: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        sub: null,
      },
    ],
    ...options,
  };
}

function tried(
  over: Partial<NonNullable<TaskRun["steps"][number]["variants"]>[number]>[],
) {
  return [
    { label: "careful", rank: 1, status: "success" as const, seq: 1 },
    { label: "deep", rank: 2, status: "running" as const, seq: 2 },
    { label: "terse", rank: 3, status: null, seq: null },
  ].map((variant, index) => ({
    kept: null,
    skill: "implement",
    model: null,
    dir: `.verdikt/runs/r/try/${variant.label}`,
    documents: `variants/${variant.label}`,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
    ...variant,
    ...over[index],
  }));
}

function itemOf(
  seq: number,
  variants: ReturnType<typeof tried>,
): TaskRun["steps"][number] {
  return {
    seq,
    stepId: "try",
    workflow: null,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    variants,
    keepFailure: null,
    status: seq === 1 ? "success" : "running",
    target: { kind: "session", sessionId: `f${String(seq)}` },
    item: { index: seq - 1, count: 3, label: seq === 1 ? "careful" : "deep" },
    sub: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    agent: null,
  };
}

describe("a task that runs a flow", () => {
  const flowTask = task("f", {
    sessions: [session("f1"), session("f2", "working"), session("f3")],
  });

  const expanded = new Set([taskRowKey("f")]);

  const GROUP = variantsRowKey({ taskId: "f", runId: "r", seq: 1 });

  it("shows its run under the task, open while it runs or waits, with each step run, then the other sessions and New session", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run()] });

    expect(keys(rows)).toEqual([
      "label:tasks",
      "task:f",
      runRowKey("f", "r"),
      sessionRowKey("f", "f1"),
      stepRowKey({ taskId: "f", runId: "r", seq: 1 }),
      sessionRowKey("f", "f2"),
      sessionRowKey("f", "f3"),
      "new-session:f",
    ]);
    expect(rows[2]).toMatchObject({
      kind: "run",
      expanded: true,
      setSize: 3,
      posInSet: 1,
    });
    expect(rows[3]).toMatchObject({
      kind: "session",
      level: 3,
      label: "Session f1",
      setSize: 3,
      posInSet: 1,
    });
    expect(rows[4]).toMatchObject({ kind: "step", label: "tests" });
    expect(rows[5]).toMatchObject({ level: 3, label: "Session f2 · 2" });
    expect(rows[6]).toMatchObject({
      kind: "session",
      level: 2,
      label: "Session f3",
      setSize: 3,
      posInSet: 2,
    });
    expect(rows[7]).toMatchObject({ kind: "new-session", standalone: true });
  });

  it("folds the steps a run kept from an earlier run into one line, and numbers the runs of one flow", () => {
    const again = run({
      runId: "r2",
      number: 2,
      keptFrom: 1,
      numbered: true,
      steps: [
        keptStep(0, "plan"),
        keptStep(1, "tests"),
        {
          agent: "claude",
          workflow: null,
          seq: 2,
          stepId: "review",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          kept: false,
          variants: null,
          keepFailure: null,
          status: "running",
          target: { kind: "session", sessionId: "f2" },
          item: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          sub: null,
        },
      ],
    });
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [again, run({ status: "success" })],
    });

    expect(rows[2]).toMatchObject({ kind: "run", numbered: true });
    expect(rows[3]).toMatchObject({
      kind: "step",
      label: "2 steps from run 1",
      kept: true,
      setSize: 2,
      posInSet: 1,
    });
    expect(rows[4]).toMatchObject({ label: "Session f2", posInSet: 2 });
    expect(
      toTreeRows([flowTask], { expanded, runs: [run()] })[2],
    ).toMatchObject({ kind: "run", numbered: false });
  });

  it("labels each item run of a foreach: step after the item it plays", () => {
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [
        run({
          steps: [
            {
              agent: "claude",
              workflow: null,
              seq: 1,
              stepId: "fix",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              kept: false,
              variants: null,
              keepFailure: null,
              status: "success",
              target: { kind: "session", sessionId: "f1" },
              item: { index: 0, count: 2, label: "auth" },
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              sub: null,
            },
            {
              agent: "claude",
              workflow: null,
              seq: 2,
              stepId: "fix",
              round: 1,
              looped: true,
              earlierSessionIds: [],
              kept: false,
              variants: null,
              keepFailure: null,
              status: "running",
              target: { kind: "session", sessionId: "f2" },
              item: { index: 1, count: 2, label: "billing" },
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              sub: null,
            },
          ],
        }),
      ],
    });

    expect(rows[3]).toMatchObject({ label: "Session f1 · auth" });
    expect(rows[4]).toMatchObject({ label: "Session f2 · 2 · billing" });
  });

  it("nests the variants of a step under one line, each with its state, and links the played ones", () => {
    const playing = tried([]);
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run({ steps: [itemOf(1, playing), itemOf(2, playing)] })],
    });

    expect(rows.slice(3, 7)).toMatchObject([
      { kind: "variants", label: "try · 3 variants", aside: "2 of 3" },
      {
        kind: "variant",
        key: sessionRowKey("f", "f1"),
        label: "careful",
        mark: "done",
        colour: null,
        open: { kind: "session", sessionId: "f1" },
      },
      { kind: "variant", label: "deep", mark: "working" },
      { kind: "variant", label: "terse", mark: "queued", open: null },
    ]);

    const broken = tried([{ status: "failed" }]);
    expect(
      toTreeRows([flowTask], {
        expanded,
        runs: [run({ steps: [itemOf(1, broken), itemOf(2, broken)] })],
      })[4],
    ).toMatchObject({ kind: "variant", label: "careful", mark: "failed" });

    const chosen = tried([
      { kept: "not-kept" },
      { status: "success", kept: "kept" },
      { status: "failed", seq: 3, kept: "not-kept" },
    ]);
    const after = toTreeRows([flowTask], {
      expanded: new Set([...expanded, GROUP]),
      runs: [run({ steps: [itemOf(1, chosen), itemOf(2, chosen)] })],
    });
    expect(after.slice(3, 7)).toMatchObject([
      { kind: "variants", aside: "deep kept" },
      {
        key: sessionRowKey("f", "f1"),
        parent: GROUP,
        mark: "not kept",
        colour: "bg-variant-1",
        open: { kind: "session", sessionId: "f1" },
      },
      {
        mark: "kept",
        colour: "bg-variant-2",
        open: { kind: "session", sessionId: "f2" },
      },
      { mark: "not kept", open: { kind: "step", seq: 3 } },
    ]);
  });

  it("keeps a group of variants open while nothing is kept, then folds it unless one of its conversations is on screen", () => {
    const undecided = tried([]);
    const decided = tried([
      { kept: "not-kept" },
      { status: "success", kept: "kept" },
      { status: "failed", seq: 3, kept: "not-kept" },
    ]);
    const opened = (
      variants: ReturnType<typeof tried>,
      shown: {
        expanded?: string[];
        folded?: string[];
        open?: string;
      } = {},
    ) => {
      const rows = toTreeRows([flowTask], {
        expanded: new Set([...expanded, ...(shown.expanded ?? [])]),
        folded: new Set(shown.folded),
        open: shown.open ?? null,
        runs: [run({ steps: [itemOf(1, variants), itemOf(2, variants)] })],
      });
      const group = rows.find((row) => row.kind === "variants");
      expect(rows.some((row) => row.kind === "variant")).toBe(group?.expanded);
      return group?.expanded;
    };

    expect(opened(undecided)).toBe(true);
    expect(opened(undecided, { folded: [GROUP] })).toBe(false);
    expect(opened(decided)).toBe(false);
    expect(opened(decided, { expanded: [GROUP] })).toBe(true);
    expect(opened(decided, { open: sessionRowKey("f", "f1") })).toBe(true);
    expect(
      opened(decided, { open: sessionRowKey("f", "f1"), folded: [GROUP] }),
    ).toBe(false);
    expect(opened(decided, { open: sessionRowKey("f", "other") })).toBe(false);
    const runs = [run({ steps: [itemOf(1, decided), itemOf(2, decided)] })];
    expect(variantsRowHolding(runs, sessionRowKey("f", "f1"))).toBe(GROUP);
    expect(variantsRowHolding(runs, sessionRowKey("f", "other"))).toBeNull();
  });

  it("opens the page of a variant not kept whose conversation was archived", () => {
    const chosen = tried([{ kept: "not-kept" }, { kept: "kept" }]);
    const rows = toTreeRows([{ ...flowTask, sessions: [] }], {
      expanded: new Set([...expanded, GROUP]),
      runs: [run({ steps: [itemOf(1, chosen), itemOf(2, chosen)] })],
    });

    expect(rows.find((row) => row.kind === "variant")).toMatchObject({
      key: stepRowKey({ taskId: "f", runId: "r", seq: 1 }),
      open: { kind: "step", seq: 1 },
    });
  });

  it("names the agent of a variant whose item asks for another one than the task's, once it started", () => {
    const playing = tried([]);
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [
        run({
          steps: [
            { ...itemOf(1, playing), agent: "claude" },
            { ...itemOf(2, playing), agent: "codex" },
          ],
        }),
      ],
    });

    expect(rows.slice(4, 7)).toMatchObject([
      { label: "careful", agent: null },
      { label: "deep", agent: "codex" },
      { label: "terse", agent: null },
    ]);
  });

  it("ends the row of a variant that plays in a lane worktree of its own with that worktree's name", () => {
    const own = tried([
      { worktree: "try-careful" },
      { worktree: "try-deep" },
      {},
    ]);
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run({ steps: [itemOf(1, own), itemOf(2, own)] })],
    });

    expect(rows.slice(4, 7)).toMatchObject([
      { label: "careful", mark: "done", worktree: "try-careful" },
      { label: "deep", mark: "working", worktree: "try-deep" },
      { label: "terse", mark: "queued", worktree: null },
    ]);
  });

  it("names the lanes of a step joined by merge: all its parts, says which were merged or left out, then the merge step", () => {
    const parts = tried([
      { worktree: "try-careful" },
      { worktree: "try-deep" },
      {},
    ]);
    const part = (seq: number) => ({
      ...itemOf(seq, parts),
      workspace: "own" as const,
      join: "all" as const,
    });
    const playing = toTreeRows([flowTask], {
      expanded,
      runs: [run({ steps: [part(1), part(2)] })],
    });
    expect(playing.slice(3, 5)).toMatchObject([
      { kind: "variants", label: "try · 3 parts" },
      { label: "careful", mark: "done", worktree: "try-careful" },
    ]);

    const merge: TaskRun["steps"][number] = {
      ...itemOf(4, tried([])),
      stepId: "merge",
      variants: null,
      item: null,
      status: "success",
      target: { kind: "step", runId: "r", seq: 4 },
      agent: null,
      merge: {
        phase: "done",
        lanes: [
          {
            lane: "careful",
            outcome: "merged",
            paths: [],
            hunks: 0,
            unmarked: [],
          },
          {
            lane: "deep",
            outcome: "merged",
            paths: [],
            hunks: 0,
            unmarked: [],
          },
          {
            lane: "terse",
            outcome: "left-out",
            paths: [],
            hunks: 0,
            unmarked: [],
          },
        ],
        next: null,
        failure: null,
        resolve: {
          agent: null,
          model: "sonnet",
          effort: "medium",
          always: false,
        },
        agent: null,
      },
    };
    const merged = tried([{}, { status: "success" }, { status: "failed" }]);
    const after = toTreeRows([flowTask], {
      expanded,
      runs: [
        run({
          steps: [
            { ...part(1), variants: merged },
            { ...part(2), variants: merged },
            merge,
          ],
        }),
      ],
    });
    expect(after.slice(3, 8)).toMatchObject([
      { kind: "variants", label: "try · 3 parts" },
      { label: "careful", mark: "merged", worktree: null },
      { label: "deep", mark: "merged" },
      { label: "terse", mark: "left out" },
      { kind: "step", label: "merge · all parts" },
    ]);
  });

  it("shows the agent that resolves a conflict of a merge: all step under it, with its model and effort, opening its session", () => {
    const merge: TaskRun["steps"][number] = {
      ...itemOf(4, tried([])),
      stepId: "merge",
      variants: null,
      item: null,
      status: "waiting",
      target: { kind: "step", runId: "r", seq: 4 },
    };
    const resolving: TaskRun["steps"][number] = {
      ...merge,
      seq: 5,
      status: "running",
      target: { kind: "session", sessionId: "s-resolve" },
      resolving: {
        does: "resolve docs/api.md",
        model: "sonnet",
        effort: "medium",
      },
    };

    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run({ steps: [merge, resolving] })],
    });

    const at = rows.findIndex(
      ({ key }) => key === stepRowKey({ taskId: "f", runId: "r", seq: 4 }),
    );
    expect(rows.slice(at, at + 2)).toMatchObject([
      { kind: "step" },
      {
        kind: "variant",
        key: sessionRowKey("f", "s-resolve"),
        label: "resolve docs/api.md",
        mark: "Sonnet · medium",
        open: { kind: "session", sessionId: "s-resolve" },
      },
    ]);
  });

  it("labels the step run of a workflow: step after its step and its workflow", () => {
    const [plan] = run().steps;
    if (plan === undefined) throw new Error("the run has a first step");
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [
        run({ steps: [{ ...plan, stepId: "deep", workflow: "ship-deep" }] }),
      ],
    });

    expect(rows[3]).toMatchObject({
      kind: "session",
      label: "workflow ship-deep",
    });
  });

  it("names the agent of a step run only when it is not the agent of the task", () => {
    const [plan, tests, review] = run().steps;
    if (plan === undefined || tests === undefined || review === undefined)
      throw new Error("the run has three steps");
    const rows = toTreeRows([flowTask], {
      expanded,
      runs: [run({ steps: [plan, tests, { ...review, agent: "codex" }] })],
    });

    expect(rows[3]).toMatchObject({ label: "Session f1", agent: null });
    expect(rows[4]).toMatchObject({ label: "tests", agent: null });
    expect(rows[5]).toMatchObject({
      label: "Session f2 · 2",
      agent: "codex",
    });
  });

  it("keeps a run that is over folded, and one the user folded, until it is expanded or holds the open row", () => {
    const over = run({ status: "success" });
    const folded = new Set([runRowKey("f", "r")]);

    expect(
      keys(toTreeRows([flowTask], { expanded, runs: [over] })),
    ).not.toContain(sessionRowKey("f", "f1"));
    expect(
      keys(toTreeRows([flowTask], { expanded, folded, runs: [run()] })),
    ).not.toContain(sessionRowKey("f", "f1"));
    expect(
      keys(
        toTreeRows([flowTask], {
          expanded: new Set([...expanded, runRowKey("f", "r")]),
          runs: [over],
        }),
      ),
    ).toContain(sessionRowKey("f", "f1"));
    expect(
      keys(
        toTreeRows([flowTask], {
          expanded,
          runs: [over],
          open: stepRowKey({ taskId: "f", runId: "r", seq: 1 }),
        }),
      ),
    ).toContain(stepRowKey({ taskId: "f", runId: "r", seq: 1 }));
  });

  it("opens a task while its run runs or waits, until the user folds it, and keeps it folded once the run is over", () => {
    const none = new Set<string>();

    expect(
      keys(toTreeRows([flowTask], { expanded: none, runs: [run()] })),
    ).toContain(runRowKey("f", "r"));
    expect(
      keys(
        toTreeRows([flowTask], {
          expanded: none,
          runs: [run({ status: "waiting" })],
        }),
      ),
    ).toContain(runRowKey("f", "r"));
    expect(
      keys(
        toTreeRows([flowTask], {
          expanded: none,
          folded: new Set([taskRowKey("f")]),
          runs: [run()],
        }),
      ),
    ).toEqual(["label:tasks", "task:f"]);
    expect(
      keys(
        toTreeRows([flowTask], {
          expanded: none,
          runs: [run({ status: "success" })],
        }),
      ),
    ).toEqual(["label:tasks", "task:f"]);
  });

  it("folds a run on the left arrow, from a step folds its run and selects it, and opens it on the right arrow", () => {
    const rows = toTreeRows([flowTask], { expanded, runs: [run()] });
    const runKey = runRowKey("f", "r");

    expect(
      moveSelection(rows, {
        selected: stepRowKey({ taskId: "f", runId: "r", seq: 1 }),
        key: "ArrowLeft",
      }),
    ).toEqual({ selected: runKey, expand: null, collapse: runKey });
    expect(
      moveSelection(rows, {
        selected: sessionRowKey("f", "f2"),
        key: "ArrowLeft",
      }),
    ).toEqual({ selected: runKey, expand: null, collapse: runKey });
    expect(moveSelection(rows, { selected: runKey, key: "ArrowLeft" })).toEqual(
      { selected: runKey, expand: null, collapse: runKey },
    );
    const folded = toTreeRows([flowTask], {
      expanded,
      folded: new Set([runKey]),
      runs: [run()],
    });
    expect(
      moveSelection(folded, { selected: runKey, key: "ArrowRight" }),
    ).toEqual({ selected: runKey, expand: runKey, collapse: null });
  });

  it("finds the session of a step run for its menu", () => {
    expect(targetOf([flowTask], sessionRowKey("f", "f2"))).toMatchObject({
      kind: "session",
      session: { id: "f2" },
    });
  });
});

describe("tasksInSidebarOrder", () => {
  const MIXED: Task[] = [
    task("a"),
    task("p", { pinned: true }),
    task("b", { state: "off" }),
    task("q", { pinned: true }),
  ];

  it("lists the pinned tasks first, then the others, each in the order the host gives", () => {
    expect(ids(tasksInSidebarOrder(MIXED))).toEqual(["p", "q", "a", "b"]);
  });

  it("follows the task rows of the sidebar, whatever is expanded", () => {
    const rows = toTreeRows(MIXED, { expanded: new Set(["task:p", "task:a"]) });
    const taskRows = rows.flatMap((row) =>
      row.kind === "task" ? [row.task.id] : [],
    );

    expect(ids(tasksInSidebarOrder(MIXED))).toEqual(taskRows);
  });

  it("gives nothing for no task", () => {
    expect(tasksInSidebarOrder([])).toEqual([]);
  });
});

describe("a task whose worktree failed", () => {
  it("is marked on its row, but not one whose worktree is being created or is ready", () => {
    const [, failed] = toTreeRows(
      [
        task("a", {
          sessions: [],
          worktree: {
            kind: "worktree",
            status: "failed",
            path: null,
            failure: "base-missing",
          },
        }),
      ],
      { expanded: new Set() },
    );

    expect(failed).toMatchObject({ worktreeFailed: true });
    for (const status of ["creating", "ready"] as const) {
      const [, other] = toTreeRows(
        [
          task("b", {
            sessions: [],
            worktree: { kind: "worktree", status, path: null, failure: null },
          }),
        ],
        { expanded: new Set() },
      );
      expect(other).toMatchObject({ worktreeFailed: false });
    }
  });

  it("leaves what its sessions need to the rows that read their status", () => {
    const [, row] = toTreeRows(
      [task("a", { sessions: [session("1", "unread")] })],
      { expanded: new Set() },
    );

    expect(row).not.toHaveProperty("needsYou");
  });
});

describe("a task that is off", () => {
  it("is marked off on its row, and one that is on is not", () => {
    const [, off] = toTreeRows([task("a", { state: "off" })], {
      expanded: new Set(),
    });
    const [, on] = toTreeRows([task("b")], { expanded: new Set() });

    expect(off).toMatchObject({ off: true });
    expect(on).toMatchObject({ off: false });
  });

  it("is shown off when its state is off or its worktree is missing", () => {
    const rows = toTreeRows([task("a", { state: "off" }), task("b")], {
      expanded: new Set(),
      missing: new Set(["b"]),
    });

    expect(rows.slice(1)).toMatchObject([
      { kind: "task", off: true },
      { kind: "task", off: true },
    ]);
  });

  it("is shown off while its worktree is known to be missing, sessions dimmed as for a task turned off", () => {
    const rows = toTreeRows([task("a"), task("b")], {
      expanded: new Set(["task:a", "task:b"]),
      missing: new Set(["a"]),
    });

    expect(rows.slice(1, 3)).toMatchObject([
      { kind: "task", off: true, task: { state: "on" } },
      { kind: "session", taskOff: true },
    ]);
    expect(rows.slice(4, 6)).toMatchObject([
      { kind: "task", off: false },
      { kind: "session", taskOff: false },
    ]);
  });
});

describe("a picked up task", () => {
  const LEA = { memberName: "Léa Moreau", memberTaskState: "on" } as const;
  const WITH_PICKED_UP: Task[] = [
    task("x", { pickedUp: LEA }),
    ...TASKS,
    task("y", { pickedUp: LEA, pinned: true }),
  ];

  it("is listed last, under Picked up, whether pinned or not", () => {
    expect(keys(toTreeRows(WITH_PICKED_UP, { expanded: new Set() }))).toEqual([
      "label:pinned",
      "task:p",
      "task:q",
      "label:tasks",
      "task:a",
      "task:b",
      "task:c",
      "label:picked-up",
      "task:x",
      "task:y",
    ]);
    expect(ids(tasksInSidebarOrder(WITH_PICKED_UP))).toEqual([
      "p",
      "q",
      "a",
      "b",
      "c",
      "x",
      "y",
    ]);
  });

  it("offers no new session once its member archived or removed it, and keeps its sessions", () => {
    const ended = task("x", {
      pickedUp: { ...LEA, memberTaskState: "archived" },
      state: "off",
    });

    const rows = toTreeRows([ended], { expanded: new Set(["task:x"]) });

    expect(rows.map((row) => row.kind)).toEqual([
      "label",
      "task",
      ...ended.sessions.map(() => "session"),
    ]);
  });

  it("is shown off once turned off, as a task of mine", () => {
    const [, row] = toTreeRows([task("x", { pickedUp: LEA, state: "off" })], {
      expanded: new Set(),
    });

    expect(row).toMatchObject({ kind: "task", off: true });
  });

  it("cannot be dragged", () => {
    const rows = toTreeRows(WITH_PICKED_UP, { expanded: new Set() });

    expect(
      dropTarget(rows, { dragged: "task:x", offsetTop: topOf(rows, "task:y") }),
    ).toBeNull();
  });
});

describe("isArrowKey", () => {
  it("knows the four arrows and nothing else", () => {
    expect(
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "u"].map(
        isArrowKey,
      ),
    ).toEqual([true, true, true, true, false, false]);
  });
});

describe("toggleTask", () => {
  it("expands a folded task and keeps the selection", () => {
    const row = taskRow(toTreeRows(TASKS, { expanded: new Set() }), "task:a");

    expect(toggleTask(row, { selected: "task:b" })).toEqual({
      selected: "task:b",
      expand: "task:a",
      collapse: null,
    });
  });

  it("folds an expanded task and keeps a selection outside it", () => {
    const row = taskRow(
      toTreeRows(TASKS, { expanded: new Set(["task:a"]) }),
      "task:a",
    );

    expect(toggleTask(row, { selected: "session:p/p1" })).toEqual({
      selected: "session:p/p1",
      expand: null,
      collapse: "task:a",
    });
    expect(toggleTask(row, { selected: null })).toMatchObject({
      selected: null,
    });
  });

  it("moves the selection to the task when it folds the selected session or New session", () => {
    const row = taskRow(
      toTreeRows(TASKS, { expanded: new Set(["task:a"]) }),
      "task:a",
    );

    expect(toggleTask(row, { selected: "session:a/a2" })).toEqual({
      selected: "task:a",
      expand: null,
      collapse: "task:a",
    });
    expect(toggleTask(row, { selected: "new-session:a" })).toEqual({
      selected: "task:a",
      expand: null,
      collapse: "task:a",
    });
  });
});

describe("moveSelection", () => {
  const rows = toTreeRows(TASKS, { expanded: new Set(["task:a"]) });

  it("takes the first row on the first arrow when nothing is selected", () => {
    expect(moveSelection(rows, { selected: null, key: "ArrowDown" })).toEqual({
      selected: "task:p",
      expand: null,
      collapse: null,
    });
    expect(
      moveSelection(rows, { selected: "task:gone", key: "ArrowUp" }),
    ).toMatchObject({ selected: "task:p" });
    expect(moveSelection([], { selected: null, key: "ArrowDown" })).toEqual({
      selected: null,
      expand: null,
      collapse: null,
    });
  });

  it("moves down and up over the labels, through the groups, without expanding, and stops at the ends", () => {
    expect(
      moveSelection(rows, { selected: "task:q", key: "ArrowDown" }),
    ).toEqual({ selected: "label:tasks", expand: null, collapse: null });
    expect(
      moveSelection(rows, { selected: "label:tasks", key: "ArrowDown" }),
    ).toEqual({ selected: "task:a", expand: null, collapse: null });
    expect(
      moveSelection(rows, { selected: "task:a", key: "ArrowDown" }),
    ).toMatchObject({ selected: "session:a/a1", expand: null });
    expect(
      moveSelection(rows, { selected: "task:b", key: "ArrowUp" }),
    ).toMatchObject({ selected: "new-session:a" });
    expect(
      moveSelection(rows, { selected: "session:a/a2", key: "ArrowDown" }),
    ).toMatchObject({ selected: "new-session:a" });
    expect(
      moveSelection(rows, { selected: "new-session:a", key: "ArrowDown" }),
    ).toMatchObject({ selected: "task:b" });
    expect(
      moveSelection(rows, { selected: "task:p", key: "ArrowUp" }),
    ).toMatchObject({ selected: "task:p" });
    expect(
      moveSelection(rows, { selected: "task:c", key: "ArrowDown" }),
    ).toMatchObject({ selected: "task:c" });
  });

  it("expands a folded task on the right arrow and does nothing more once it is open", () => {
    expect(
      moveSelection(rows, { selected: "task:b", key: "ArrowRight" }),
    ).toEqual({ selected: "task:b", expand: "task:b", collapse: null });
    expect(
      moveSelection(rows, { selected: "task:a", key: "ArrowRight" }),
    ).toEqual({ selected: "task:a", expand: null, collapse: null });
    expect(
      moveSelection(rows, { selected: "session:a/a1", key: "ArrowRight" }),
    ).toEqual({ selected: "session:a/a1", expand: null, collapse: null });
  });

  it("folds a task on the left arrow, and from a session folds its task and selects it", () => {
    expect(
      moveSelection(rows, { selected: "task:a", key: "ArrowLeft" }),
    ).toEqual({ selected: "task:a", expand: null, collapse: "task:a" });
    expect(
      moveSelection(rows, { selected: "task:b", key: "ArrowLeft" }),
    ).toEqual({ selected: "task:b", expand: null, collapse: null });
    expect(
      moveSelection(rows, { selected: "session:a/a2", key: "ArrowLeft" }),
    ).toEqual({ selected: "task:a", expand: null, collapse: "task:a" });
    expect(
      moveSelection(rows, { selected: "new-session:a", key: "ArrowLeft" }),
    ).toEqual({ selected: "task:a", expand: null, collapse: "task:a" });
  });
});

describe("dropTarget", () => {
  const rows = toTreeRows(TASKS, { expanded: new Set(["task:a"]) });

  it("puts a task before the task under the upper half of the pointer's row", () => {
    expect(
      dropTarget(rows, { dragged: "task:c", offsetTop: topOf(rows, "task:a") }),
    ).toEqual({ taskId: "c", beforeTaskId: "a" });
    expect(
      dropTarget(rows, {
        dragged: "task:c",
        offsetTop: topOf(rows, "task:b") + 13,
      }),
    ).toEqual({ taskId: "c", beforeTaskId: "b" });
  });

  it("puts a task before the next one when the pointer is over the lower half or the sessions", () => {
    expect(
      dropTarget(rows, {
        dragged: "task:c",
        offsetTop: topOf(rows, "session:a/a2"),
      }),
    ).toEqual({ taskId: "c", beforeTaskId: "b" });
    expect(
      dropTarget(rows, {
        dragged: "task:p",
        offsetTop: topOf(rows, "task:q") + 20,
      }),
    ).toEqual({ taskId: "p", beforeTaskId: null });
  });

  it("puts a task at the end of the last section from anywhere below the rows", () => {
    expect(dropTarget(rows, { dragged: "task:a", offsetTop: 10_000 })).toEqual({
      taskId: "a",
      beforeTaskId: null,
    });
  });

  it("takes the section's label for its first place", () => {
    expect(
      dropTarget(rows, {
        dragged: "task:b",
        offsetTop: topOf(rows, "label:tasks"),
      }),
    ).toEqual({ taskId: "b", beforeTaskId: "a" });
  });

  it("refuses the other section", () => {
    expect(
      dropTarget(rows, { dragged: "task:a", offsetTop: topOf(rows, "task:q") }),
    ).toBeNull();
    expect(
      dropTarget(rows, {
        dragged: "task:p",
        offsetTop: topOf(rows, "task:b"),
      }),
    ).toBeNull();
  });

  it("gives nothing when the task would stay where it is", () => {
    expect(
      dropTarget(rows, { dragged: "task:b", offsetTop: topOf(rows, "task:b") }),
    ).toBeNull();
    expect(
      dropTarget(rows, { dragged: "task:b", offsetTop: topOf(rows, "task:c") }),
    ).toBeNull();
    expect(
      dropTarget(rows, { dragged: "task:c", offsetTop: 10_000 }),
    ).toBeNull();
  });

  it("drags only a task row that is listed", () => {
    expect(
      dropTarget(rows, { dragged: "session:a/a1", offsetTop: 0 }),
    ).toBeNull();
    expect(dropTarget(rows, { dragged: "task:gone", offsetTop: 0 })).toBeNull();
  });
});

describe("dropLine", () => {
  const rows = toTreeRows(TASKS, { expanded: new Set(["task:q"]) });

  it("draws the line above the task the dragged one goes before", () => {
    expect(dropLine(rows, { taskId: "c", beforeTaskId: "a" })).toEqual({
      key: "task:a",
      edge: "top",
    });
  });

  it("draws the line under the last row of the section for its end", () => {
    expect(dropLine(rows, { taskId: "p", beforeTaskId: null })).toEqual({
      key: "new-session:q",
      edge: "bottom",
    });
    expect(dropLine(rows, { taskId: "a", beforeTaskId: null })).toEqual({
      key: "task:c",
      edge: "bottom",
    });
  });

  it("draws nothing for a task that is not listed", () => {
    expect(dropLine(rows, { taskId: "gone", beforeTaskId: null })).toBeNull();
  });
});

describe("reorderTasks", () => {
  it("moves a task before another, or to the end of its section", () => {
    expect(
      reorderTasks(TASKS, { taskId: "c", beforeTaskId: "a" }).map(
        (moved) => moved.id,
      ),
    ).toEqual(["p", "q", "c", "a", "b"]);
    expect(
      reorderTasks(TASKS, { taskId: "p", beforeTaskId: null }).map(
        (moved) => moved.id,
      ),
    ).toEqual(["q", "p", "a", "b", "c"]);
  });

  it("keeps the order for an unknown task, an unknown place or a move before itself", () => {
    const order = TASKS.map((kept) => kept.id);

    for (const move of [
      { taskId: "gone", beforeTaskId: null },
      { taskId: "a", beforeTaskId: "gone" },
      { taskId: "a", beforeTaskId: "a" },
    ]) {
      expect(reorderTasks(TASKS, move).map((kept) => kept.id)).toEqual(order);
    }
  });
});

describe("undoMove", () => {
  it("puts a moved task back before the task that followed it in its section", () => {
    const move = { taskId: "a", beforeTaskId: null };
    const undo = undoMove(TASKS, move);
    if (undo === null) throw new Error("nothing to undo");

    expect(undo).toEqual({ taskId: "a", beforeTaskId: "b" });
    expect(ids(reorderTasks(reorderTasks(TASKS, move), undo))).toEqual(
      ids(TASKS),
    );
  });

  it("puts the last task of a section back at its end", () => {
    expect(undoMove(TASKS, { taskId: "q", beforeTaskId: "p" })).toEqual({
      taskId: "q",
      beforeTaskId: null,
    });
    expect(undoMove(TASKS, { taskId: "c", beforeTaskId: "a" })).toEqual({
      taskId: "c",
      beforeTaskId: null,
    });
  });

  it("undoes one move and keeps another made after it", () => {
    const failed = { taskId: "c", beforeTaskId: "a" };
    const undo = undoMove(TASKS, failed);
    if (undo === null) throw new Error("nothing to undo");
    const kept = { taskId: "p", beforeTaskId: null };
    const both = reorderTasks(reorderTasks(TASKS, failed), kept);

    expect(ids(reorderTasks(both, undo))).toEqual(["q", "p", "a", "b", "c"]);
  });

  it("has nothing to undo for a task that is not listed", () => {
    expect(undoMove(TASKS, { taskId: "gone", beforeTaskId: null })).toBeNull();
  });
});

describe("targetOf", () => {
  it("aims at the task of a task row", () => {
    expect(targetOf(TASKS, taskRowKey("b"))).toEqual({
      kind: "task",
      task: TASKS[3],
    });
  });

  it("aims at the session of a session row, with its task", () => {
    expect(targetOf(TASKS, sessionRowKey("p", "p2"))).toEqual({
      kind: "session",
      task: TASKS[0],
      session: TASKS[0]?.sessions[1],
    });
  });

  it("aims at nothing for a row it cannot find", () => {
    expect(targetOf(TASKS, taskRowKey("gone"))).toBeNull();
    expect(targetOf(TASKS, sessionRowKey("p", "gone"))).toBeNull();
    expect(targetOf(TASKS, "label:pinned")).toBeNull();
    expect(targetOf(TASKS, "new-session:p")).toBeNull();
  });
});

function rowHeldOnAChoice(
  agent: NonNullable<TaskRun["steps"][number]["merge"]>["agent"],
  status: TaskRun["status"] = "waiting",
) {
  const [, row] = toTreeRows([task("f", { sessions: [] })], {
    expanded: new Set(),
    runs: [
      run({
        status,
        steps: run().steps.map((step, index) =>
          index === 1
            ? {
                ...step,
                status: "waiting",
                merge: {
                  phase: "held",
                  lanes: [],
                  next: null,
                  failure: "choice",
                  resolve: {
                    agent: null,
                    model: "sonnet",
                    effort: "medium",
                    always: false,
                  },
                  agent,
                },
              }
            : step,
        ),
      }),
    ],
  });
  return row;
}

describe("a task whose flow waits on a suspended step", () => {
  it("counts its suspended steps on its row, and nothing for a task with none", () => {
    const suspended = run({
      status: "suspended",
      steps: run().steps.map((step, index) =>
        index === 1 ? { ...step, status: "suspended" } : step,
      ),
    });
    const [, waiting] = toTreeRows([task("f", { sessions: [] })], {
      expanded: new Set(),
      runs: [suspended],
    });
    const [, quiet] = toTreeRows([task("f", { sessions: [] })], {
      expanded: new Set(),
      runs: [run()],
    });

    expect(waiting).toMatchObject({ steps: { steps: 1 } });
    expect(quiet).toMatchObject({ steps: { steps: 0 } });
  });

  it("counts a merge that waits for a person to choose a version, not one an agent's session waits in, nor one of a run that is over", () => {
    const agent = {
      seq: 5,
      sessionId: "s",
      review: false,
      paths: ["a.md"],
      hunks: 1,
      runsOnce: false,
    };

    expect(rowHeldOnAChoice(null)).toMatchObject({ steps: { steps: 1 } });
    expect(rowHeldOnAChoice(agent)).toMatchObject({ steps: { steps: 0 } });
    expect(rowHeldOnAChoice(null, "canceled")).toMatchObject({
      steps: { steps: 0 },
    });
  });
});

describe("many tasks with many runs", () => {
  const MANY = Array.from({ length: 50 }, (_, index) => task(`t${index}`));

  function countedRuns(): { runs: TaskRun[]; reads: () => number } {
    let reads = 0;
    const runs = [3, 2, 1].flatMap((number) =>
      MANY.map(({ id }) => {
        const over = run({ runId: `${id}-${number}`, status: "success" });
        return Object.defineProperty(over, "taskId", {
          enumerable: false,
          get: () => {
            reads += 1;
            return id;
          },
        });
      }),
    );
    return { runs, reads: () => reads };
  }

  it("looks at each run once to find its task, and not again while the runs stay the same", () => {
    const { runs, reads } = countedRuns();

    toTreeRows(MANY, { expanded: new Set(), runs });
    expect(reads()).toBe(runs.length);

    toTreeRows(MANY, { expanded: new Set(), runs, open: taskRowKey("t1") });
    expect(reads()).toBe(runs.length);
  });

  it("lists the runs of each task in the order they came, and follows new runs", () => {
    const { runs } = countedRuns();
    const expanded = new Set([taskRowKey("t7")]);
    const runIdsIn = (shown: readonly TaskRun[]) =>
      toTreeRows(MANY, { expanded, runs: shown }).flatMap((row) =>
        row.kind === "run" ? [row.run.runId] : [],
      );

    expect(runIdsIn(runs)).toEqual(["t7-3", "t7-2", "t7-1"]);
    expect(
      runIdsIn([
        run({ taskId: "t7", runId: "t7-4", status: "success" }),
        ...runs,
      ]),
    ).toEqual(["t7-4", "t7-3", "t7-2", "t7-1"]);
  });
});
