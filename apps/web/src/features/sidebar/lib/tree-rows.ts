import type { MoveTaskInput, Session, Task, TaskRunning } from "@repo/sdk";

import { readsOff, readsPaused } from "~/lib/missing-worktree";
import { isPickedUp, pickedUpEndOf } from "~/lib/picked-up-task";
import type { RowTarget } from "~/lib/row-actions";
import {
  SIDEBAR_SECTIONS,
  type SidebarSectionKey,
  sidebarSectionOf,
} from "~/lib/sidebar-sections";

type TaskRowKey = `task:${string}`;

type SessionRowKey = `session:${string}/${string}`;

type NewSessionRowKey = `new-session:${string}`;

export type TreeRow =
  | { kind: "label"; key: SidebarSectionKey; text: string }
  | {
      kind: "task";
      key: TaskRowKey;
      task: Task;
      expanded: boolean;
      worktreeFailed: boolean;
      off: boolean;
      paused: boolean;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "session";
      key: SessionRowKey;
      taskId: string;
      taskOff: boolean;
      session: Session;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "new-session";
      key: NewSessionRowKey;
      taskId: string;
      setSize: number;
      posInSet: number;
    };

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

export type TreeMove = {
  selected: string | null;
  expand: string | null;
  collapse: string | null;
};

export type DropLine = { key: string; edge: "top" | "bottom" };

type Placed = { row: TreeRow; top: number };

type TreeShown = {
  expanded: ReadonlySet<string>;
  missing?: ReadonlySet<string>;
  readings?: ReadonlyMap<string, TaskRunning>;
};

const NONE_MISSING: ReadonlySet<string> = new Set();
const NO_READINGS: ReadonlyMap<string, TaskRunning> = new Map();
const LABEL_HEIGHT = 30;
const ITEM_HEIGHT = 28;
const ARROW_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

export function taskRowKey(taskId: string): TaskRowKey {
  return `task:${taskId}`;
}

export function sessionRowKey(
  taskId: string,
  sessionId: string,
): SessionRowKey {
  return `session:${taskId}/${sessionId}`;
}

function newSessionRowKey(taskId: string): NewSessionRowKey {
  return `new-session:${taskId}`;
}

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
  return row.kind === "label" ? LABEL_HEIGHT : ITEM_HEIGHT;
}

export function isArrowKey(key: string): key is ArrowKey {
  return ARROW_KEYS.has(key);
}

function worktreeFailed(task: Task): boolean {
  return task.worktree.status === "failed";
}

export function toTreeRows(
  tasks: readonly Task[],
  { expanded, missing = NONE_MISSING, readings = NO_READINGS }: TreeShown,
): TreeRow[] {
  return SIDEBAR_SECTIONS.flatMap(({ key, text }) => {
    const section = tasks.filter((task) => sidebarSectionOf(task) === key);
    if (section.length === 0) return [];
    return [
      { kind: "label" as const, key, text },
      ...section.flatMap((task, index) =>
        taskRows(task, {
          expanded: expanded.has(taskRowKey(task.id)),
          ...readingOf({
            task,
            running: readings.get(task.id),
            missing: missing.has(task.id),
          }),
          setSize: section.length,
          posInSet: index + 1,
        }),
      ),
    ];
  });
}

function readingOf({
  task,
  running,
  missing,
}: {
  task: Task;
  running: TaskRunning | undefined;
  missing: boolean;
}): { off: boolean; paused: boolean } {
  const paused = !missing && readsPaused(task, running);
  return { off: !paused && (missing || readsOff(task, running)), paused };
}

function taskRows(
  task: Task,
  {
    off,
    paused,
    ...position
  }: {
    expanded: boolean;
    off: boolean;
    paused: boolean;
    setSize: number;
    posInSet: number;
  },
): TreeRow[] {
  const row: TreeRow = {
    kind: "task",
    key: taskRowKey(task.id),
    task,
    worktreeFailed: worktreeFailed(task),
    off,
    paused,
    ...position,
  };
  if (!position.expanded) return [row];
  const startable = pickedUpEndOf(task) === null;
  const setSize = task.sessions.length + (startable ? 1 : 0);
  return [
    row,
    ...task.sessions.map((session, index): TreeRow => ({
      kind: "session",
      key: sessionRowKey(task.id, session.id),
      taskId: task.id,
      taskOff: off || paused,
      session,
      setSize,
      posInSet: index + 1,
    })),
    ...(startable
      ? [
          {
            kind: "new-session",
            key: newSessionRowKey(task.id),
            taskId: task.id,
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
      return current.kind === "task" && !current.expanded
        ? { ...stay, expand: current.key }
        : stay;
    case "ArrowLeft":
      return collapseFrom(current);
  }
}

export function toggleTask(
  row: Extract<TreeRow, { kind: "task" }>,
  selected: string | null,
): TreeMove {
  if (!row.expanded) return { selected, expand: row.key, collapse: null };
  const insideIt =
    (selected?.startsWith(`session:${row.task.id}/`) ?? false) ||
    selected === newSessionRowKey(row.task.id);
  return {
    selected: insideIt ? row.key : selected,
    expand: null,
    collapse: row.key,
  };
}

function collapseFrom(row: Exclude<TreeRow, { kind: "label" }>): TreeMove {
  if (row.kind !== "task") {
    const task = taskRowKey(row.taskId);
    return { selected: task, expand: null, collapse: task };
  }
  return {
    selected: row.key,
    expand: null,
    collapse: row.expanded ? row.key : null,
  };
}

function layOut(rows: readonly TreeRow[]): Placed[] {
  let top = 0;
  return rows.map((row) => {
    const placed = { row, top };
    top += rowHeight(row);
    return placed;
  });
}

function sectionOf(
  placed: readonly Placed[],
  label: SidebarSectionKey,
): Placed[] {
  const start = placed.findIndex(({ row }) => row.key === label);
  if (start === -1) return [];
  const end = placed.findIndex(
    ({ row }, index) => index > start && row.kind === "label",
  );
  return placed.slice(start, end === -1 ? placed.length : end);
}

function draggedTask(rows: readonly TreeRow[], dragged: string): Task | null {
  const row = rows.find((candidate) => candidate.key === dragged);
  return row?.kind === "task" && !isPickedUp(row.task) ? row.task : null;
}

export function dropTarget(
  rows: readonly TreeRow[],
  drag: { dragged: string; offsetTop: number },
): MoveTaskInput | null {
  const task = draggedTask(rows, drag.dragged);
  if (task === null) return null;
  const placed = layOut(rows);
  const section = sectionOf(placed, sidebarSectionOf(task));
  const first = section[0];
  const last = section.at(-1);
  if (first === undefined || last === undefined) return null;
  const isLastSection = last === placed.at(-1);
  const end = last.top + rowHeight(last.row);
  if (drag.offsetTop < first.top) return null;
  if (drag.offsetTop >= end && !isLastSection) return null;
  const tasks = section.flatMap(({ row, top }) =>
    row.kind === "task" ? [{ task: row.task, top }] : [],
  );
  const before =
    tasks.find(({ top }) => drag.offsetTop < top + ITEM_HEIGHT / 2)?.task ??
    null;
  const at = tasks.findIndex((candidate) => candidate.task.id === task.id);
  const next = tasks[at + 1]?.task ?? null;
  if (before?.id === task.id || before?.id === next?.id) return null;
  return { taskId: task.id, beforeTaskId: before?.id ?? null };
}

export function dropLine(
  rows: readonly TreeRow[],
  target: MoveTaskInput,
): DropLine | null {
  if (target.beforeTaskId !== null) {
    return { key: taskRowKey(target.beforeTaskId), edge: "top" };
  }
  const task = draggedTask(rows, taskRowKey(target.taskId));
  if (task === null) return null;
  const last = sectionOf(layOut(rows), sidebarSectionOf(task)).at(-1);
  return last === undefined ? null : { key: last.row.key, edge: "bottom" };
}

export function reorderTasks(
  tasks: readonly Task[],
  move: MoveTaskInput,
): Task[] {
  const task = tasks.find((candidate) => candidate.id === move.taskId);
  if (task === undefined || move.beforeTaskId === move.taskId) {
    return [...tasks];
  }
  const rest = tasks.filter((candidate) => candidate !== task);
  const at =
    move.beforeTaskId === null
      ? rest.findLastIndex(
          (candidate) => sidebarSectionOf(candidate) === sidebarSectionOf(task),
        ) + 1
      : rest.findIndex((candidate) => candidate.id === move.beforeTaskId);
  if (at === -1) return [...tasks];
  return [...rest.slice(0, at), task, ...rest.slice(at)];
}

export function undoMove(
  tasks: readonly Task[],
  move: MoveTaskInput,
): MoveTaskInput | null {
  const at = tasks.findIndex((candidate) => candidate.id === move.taskId);
  const task = tasks[at];
  if (task === undefined) return null;
  const next = tasks
    .slice(at + 1)
    .find(
      (candidate) => sidebarSectionOf(candidate) === sidebarSectionOf(task),
    );
  return { taskId: task.id, beforeTaskId: next?.id ?? null };
}
