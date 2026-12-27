import type { MoveTaskInput, Task } from "@repo/sdk";

import { taskRowKey } from "~/features/sidebar/lib/row-keys";
import {
  ITEM_HEIGHT,
  rowHeight,
  type TreeRow,
} from "~/features/sidebar/lib/tree-rows";
import { isPickedUp } from "~/lib/picked-up-task";
import {
  type SidebarSectionKey,
  sidebarSectionOf,
} from "~/lib/sidebar-sections";

export type DropLine = { key: string; edge: "top" | "bottom" };

type Placed = { row: TreeRow; top: number };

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
    ({ row }, index) =>
      index > start && (row.kind === "label" || row.kind === "group"),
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
