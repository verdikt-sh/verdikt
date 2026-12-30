import type { Session, StepTarget, SubStep, Task, TaskRun } from "@repo/sdk";

import type {
  AutomationsMark,
  AutomationTreeRow,
} from "~/features/sidebar/lib/automation-rows";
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
import { showsOff } from "~/lib/missing-worktree";
import { startsStandalone } from "~/lib/new-session-label";
import { takesNewSessions } from "~/lib/picked-up-task";
import type { RowTarget } from "~/lib/row-actions";
import { standaloneSessions } from "~/lib/run-sessions";
import {
  type SidebarGroupKey,
  SIDEBAR_SECTIONS,
  type SidebarSectionKey,
  sidebarSectionOf,
} from "~/lib/sidebar-sections";
import type { VariantColour } from "~/lib/variant-colour";
import type { WorkflowStepShown } from "~/lib/workflow-status";

type RowLevel = 2 | 3 | 4;

type RunChild = {
  parent: RunRowKey | StepRowKey | VariantsRowKey;
  level: 3 | 4;
  label: string;
  taskId: string;
  taskOff: boolean;
  runId: string;
  setSize: number;
  posInSet: number;
};

export type TasksWaiting = {
  taskIds: readonly string[];
  attention: RunAttention;
  worktreeFailed: boolean;
};

export type TreeRow =
  | { kind: "label"; key: SidebarSectionKey; text: string }
  | {
      kind: "group";
      key: SidebarGroupKey;
      text: string;
      count: number;
      expanded: boolean;
      first: boolean;
      waits: TasksWaiting | null;
      mark: AutomationsMark | null;
    }
  | AutomationTreeRow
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
      agent: string | null;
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
      agent: string | null;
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
      expanded: boolean;
      attention: RunAttention;
    } & RunChild)
  | ({
      kind: "variant";
      key: VariantRowKey | SessionRowKey | StepRowKey;
      mark: string;
      agent: string | null;
      runAgent: string;
      colour: VariantColour | null;
      open: StepTarget | null;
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
const byTask = new WeakMap<
  readonly TaskRun[],
  ReadonlyMap<string, readonly TaskRun[]>
>();
const LABEL_HEIGHT = 30;
const GROUP_GAP = 10;
export const ITEM_HEIGHT = 28;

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

export function rowHeight(row: TreeRow): number {
  if (row.kind === "label") return LABEL_HEIGHT;
  return row.kind === "group" && !row.first
    ? ITEM_HEIGHT + GROUP_GAP
    : ITEM_HEIGHT;
}

function worktreeFailed(task: Task): boolean {
  return task.worktree.status === "failed";
}

function runsOfTask(
  runs: readonly TaskRun[],
  taskId: string,
): readonly TaskRun[] {
  const grouped = byTask.get(runs) ?? Map.groupBy(runs, (run) => run.taskId);
  byTask.set(runs, grouped);
  return grouped.get(taskId) ?? NO_RUNS;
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
    (!folded.has(key) && runsOfTask(runs, taskId).some(runIsOn))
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
  const grouped = Map.groupBy(tasks, sidebarSectionOf);
  return SIDEBAR_SECTIONS.flatMap(({ key, text }): TreeRow[] => {
    const section = grouped.get(key) ?? [];
    if (section.length === 0) return [];
    const isFolded = key === "label:tasks" && folded.has(key);
    const heading: TreeRow =
      key === "label:tasks"
        ? {
            kind: "group",
            key,
            text,
            count: section.length,
            expanded: !isFolded,
            first: !grouped.has("label:pinned"),
            waits: isFolded ? tasksWaiting(section, runs) : null,
            mark: null,
          }
        : { kind: "label", key, text };
    if (isFolded) return [heading];
    return [
      heading,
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
            runs: runsOfTask(runs, task.id),
          },
        }),
      ),
    ];
  });
}

function tasksWaiting(
  tasks: readonly Task[],
  runs: readonly TaskRun[],
): TasksWaiting {
  const taskIds = tasks.map(({ id }) => id);
  const ids = new Set(taskIds);
  return {
    taskIds,
    attention: {
      ...runsAttention(runs.filter(({ taskId }) => ids.has(taskId))),
      sessions: tasks.flatMap(({ sessions }) => sessions),
    },
    worktreeFailed: tasks.some(worktreeFailed),
  };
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
