import type { Session, SubStep, Task, TaskRun } from "@repo/sdk";

import type { PhaseRow } from "~/features/sidebar/lib/phase-rows";
import {
  type NewSessionRowKey,
  newSessionRowKey,
  type RunRowKey,
  type SessionRowKey,
  sessionRowKey,
  type StepRowKey,
  type TaskRowKey,
  taskRowKey,
  type VariantRowKey,
  type VariantsRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  type RunAttention,
  runIsOn,
  runsAttention,
  type StepsAttention,
} from "~/features/sidebar/lib/run-attention";
import { type RunsShown, runRows } from "~/features/sidebar/lib/run-rows";
import type { AgentLabel } from "~/lib/agent";
import { showsOff } from "~/lib/missing-worktree";
import { startsStandalone } from "~/lib/new-session-label";
import { takesNewSessions } from "~/lib/picked-up-task";
import type { RowTarget } from "~/lib/row-actions";
import { standaloneSessions } from "~/lib/run-sessions";
import {
  SIDEBAR_SECTIONS,
  type SidebarSectionKey,
  sidebarSectionOf,
} from "~/lib/sidebar-sections";
import type { VariantColour } from "~/lib/variant-colour";
import type { WorkflowStepShown } from "~/lib/workflow-status";

type RowLevel = 2 | 3 | 4;

export type VariantOpen =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; seq: number }
  | null;

type RunChild = {
  parent: RunRowKey | StepRowKey;
  level: 3 | 4;
  label: string;
  taskId: string;
  taskOff: boolean;
  runId: string;
  setSize: number;
  posInSet: number;
};

export type TreeRow =
  | { kind: "label"; key: SidebarSectionKey; text: string }
  | {
      kind: "task";
      key: TaskRowKey;
      task: Task;
      expanded: boolean;
      worktreeFailed: boolean;
      steps: StepsAttention;
      off: boolean;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "run";
      key: RunRowKey;
      taskId: string;
      taskOff: boolean;
      run: TaskRun;
      numbered: boolean;
      expanded: boolean;
      attention: RunAttention | null;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "session";
      key: SessionRowKey;
      parent: TaskRowKey | RunRowKey | StepRowKey;
      level: RowLevel;
      label: string;
      agent: AgentLabel | null;
      taskId: string;
      taskOff: boolean;
      session: Session;
      workflow: WorkflowStepShown | null;
      expanded: boolean | null;
      setSize: number;
      posInSet: number;
    }
  | PhaseRow
  | {
      kind: "step";
      key: StepRowKey;
      parent: RunRowKey | StepRowKey;
      level: 3 | 4;
      label: string;
      agent: AgentLabel | null;
      taskId: string;
      taskOff: boolean;
      runId: string;
      step: SubStep;
      kept: boolean;
      expanded: boolean | null;
      attention: RunAttention | null;
      setSize: number;
      posInSet: number;
    }
  | ({
      kind: "variants";
      key: VariantsRowKey;
      aside: string | null;
      attention: RunAttention;
    } & RunChild)
  | ({
      kind: "variant";
      key: VariantRowKey | SessionRowKey | StepRowKey;
      mark: string;
      agent: AgentLabel | null;
      colour: VariantColour | null;
      open: VariantOpen;
      worktree: string | null;
      attention: RunAttention;
    } & RunChild)
  | {
      kind: "new-session";
      key: NewSessionRowKey;
      taskId: string;
      standalone: boolean;
      setSize: number;
      posInSet: number;
    };

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

export type TreeMove = {
  selected: string | null;
  expand: string | null;
  collapse: string | null;
};

type FoldableRow = Extract<
  TreeRow,
  { kind: "task" | "run" | "step" | "session" }
>;

type TreeShown = {
  expanded: ReadonlySet<string>;
  folded?: ReadonlySet<string>;
  missing?: ReadonlySet<string>;
  runs?: readonly TaskRun[];
  open?: string | null;
};

const NONE_MISSING: ReadonlySet<string> = new Set();
const NONE_FOLDED: ReadonlySet<string> = new Set();
const NO_RUNS: readonly TaskRun[] = [];
const LABEL_HEIGHT = 30;
export const ITEM_HEIGHT = 28;
const ARROW_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

export function targetOf(
  tasks: readonly Task[],
  key: string,
): RowTarget | null {
  for (const task of tasks) {
    if (key === taskRowKey(task.id)) return { kind: "task", task };
    const session = task.sessions.find(
      (candidate) => key === sessionRowKey(task.id, candidate.id),
    );
    if (session !== undefined) return { kind: "session", task, session };
  }
  return null;
}

export function namedWithAgent({
  label,
  agent,
}: {
  label: string;
  agent: AgentLabel | null;
}): string {
  return agent === null ? label : `${label} · ${agent}`;
}

export function rowHeight(row: TreeRow): number {
  return row.kind === "label" ? LABEL_HEIGHT : ITEM_HEIGHT;
}

export function isArrowKey(key: string): key is ArrowKey {
  return ARROW_KEYS.has(key);
}

function worktreeFailed(task: Task): boolean {
  return task.worktree.status === "failed";
}

export function taskIsOpen(
  taskId: string,
  {
    expanded,
    folded,
    runs,
  }: {
    expanded: ReadonlySet<string>;
    folded: ReadonlySet<string>;
    runs: readonly TaskRun[];
  },
): boolean {
  const key = taskRowKey(taskId);
  return (
    expanded.has(key) ||
    (!folded.has(key) &&
      runs.some((run) => run.taskId === taskId && runIsOn(run)))
  );
}

export function toTreeRows(
  tasks: readonly Task[],
  {
    expanded,
    folded = NONE_FOLDED,
    missing = NONE_MISSING,
    runs = NO_RUNS,
    open = null,
  }: TreeShown,
): TreeRow[] {
  return SIDEBAR_SECTIONS.flatMap(({ key, text }) => {
    const section = tasks.filter((task) => sidebarSectionOf(task) === key);
    if (section.length === 0) return [];
    return [
      { kind: "label" as const, key, text },
      ...section.flatMap((task, index) =>
        taskRows(task, {
          expanded: taskIsOpen(task.id, { expanded, folded, runs }),
          off: showsOff(task, missing.has(task.id)),
          setSize: section.length,
          posInSet: index + 1,
          runs: {
            expanded,
            folded,
            open,
            runs: runs.filter((run) => run.taskId === task.id),
          },
        }),
      ),
    ];
  });
}

function taskRows(
  task: Task,
  {
    off,
    runs,
    ...position
  }: {
    expanded: boolean;
    off: boolean;
    setSize: number;
    posInSet: number;
    runs: RunsShown;
  },
): TreeRow[] {
  const row: TreeRow = {
    kind: "task",
    key: taskRowKey(task.id),
    task,
    worktreeFailed: worktreeFailed(task),
    steps: runsAttention(runs.runs),
    off,
    ...position,
  };
  if (!position.expanded) return [row];
  const startable = takesNewSessions(task);
  const sessions = standaloneSessions(task.sessions, runs.runs);
  const setSize = runs.runs.length + sessions.length + (startable ? 1 : 0);
  return [
    row,
    ...runs.runs.flatMap((run, index) =>
      runRows(task, {
        run,
        off,
        shown: runs,
        setSize,
        posInSet: index + 1,
      }),
    ),
    ...sessions.map((session, index): TreeRow => ({
      kind: "session",
      key: sessionRowKey(task.id, session.id),
      parent: row.key,
      level: 2,
      label: session.title,
      agent: null,
      taskId: task.id,
      taskOff: off,
      session,
      workflow: null,
      expanded: null,
      setSize,
      posInSet: runs.runs.length + index + 1,
    })),
    ...(startable
      ? [
          {
            kind: "new-session",
            key: newSessionRowKey(task.id),
            taskId: task.id,
            standalone: startsStandalone(task, runs.runs),
            setSize,
            posInSet: setSize,
          } satisfies TreeRow,
        ]
      : []),
  ];
}

export function moveSelection(
  rows: readonly TreeRow[],
  move: { selected: string | null; key: ArrowKey },
): TreeMove {
  const items = rows.filter((row) => row.kind !== "label");
  const at = items.findIndex((row) => row.key === move.selected);
  const current = items[at];
  if (current === undefined) {
    return { selected: items[0]?.key ?? null, expand: null, collapse: null };
  }
  const stay = { selected: current.key, expand: null, collapse: null };
  switch (move.key) {
    case "ArrowDown":
      return { ...stay, selected: (items[at + 1] ?? current).key };
    case "ArrowUp":
      return { ...stay, selected: (items[at - 1] ?? current).key };
    case "ArrowRight":
      return foldable(current) && current.expanded === false
        ? { ...stay, expand: current.key }
        : stay;
    case "ArrowLeft":
      return collapseFrom(current);
  }
}

function foldable(row: TreeRow): row is FoldableRow {
  return (
    row.kind === "task" ||
    row.kind === "run" ||
    ((row.kind === "step" || row.kind === "session") && row.expanded !== null)
  );
}

function holds(
  rows: readonly TreeRow[],
  { key, selected }: { key: string; selected: string | null },
): boolean {
  const row = rows.find((candidate) => candidate.key === selected);
  if (row === undefined || !("parent" in row)) return false;
  return row.parent === key || holds(rows, { key, selected: row.parent });
}

export function toggleTask(
  row: FoldableRow,
  {
    selected,
    rows = [],
  }: { selected: string | null; rows?: readonly TreeRow[] },
): TreeMove {
  if (!row.expanded) return { selected, expand: row.key, collapse: null };
  const insideIt =
    row.kind !== "task"
      ? holds(rows, { key: row.key, selected })
      : (selected?.startsWith(`session:${row.task.id}/`) ?? false) ||
        (selected?.startsWith(`step:${row.task.id}/`) ?? false) ||
        (selected?.startsWith(`variants:${row.task.id}/`) ?? false) ||
        (selected?.startsWith(`variant:${row.task.id}/`) ?? false) ||
        (selected?.startsWith(`run:${row.task.id}/`) ?? false) ||
        selected === newSessionRowKey(row.task.id);
  return {
    selected: insideIt ? row.key : selected,
    expand: null,
    collapse: row.key,
  };
}

function parentOf(row: Exclude<TreeRow, { kind: "label" | "task" }>): string {
  switch (row.kind) {
    case "session":
    case "step":
    case "variants":
    case "variant":
    case "phase":
      return row.parent;
    case "run":
    case "new-session":
      return taskRowKey(row.taskId);
  }
}

function collapseFrom(row: Exclude<TreeRow, { kind: "label" }>): TreeMove {
  if ("expanded" in row && row.kind !== "task" && row.expanded === true) {
    return { selected: row.key, expand: null, collapse: row.key };
  }
  if (row.kind !== "task") {
    const parent = parentOf(row);
    return { selected: parent, expand: null, collapse: parent };
  }
  return {
    selected: row.key,
    expand: null,
    collapse: row.expanded ? row.key : null,
  };
}
