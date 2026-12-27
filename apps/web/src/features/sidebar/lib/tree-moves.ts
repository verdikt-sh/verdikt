import type { AutomationTreeRow } from "~/features/sidebar/lib/automation-rows";
import { newSessionRowKey, taskRowKey } from "~/features/sidebar/lib/row-keys";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

export type TreeMove = {
  selected: string | null;
  expand: string | null;
  collapse: string | null;
};

type FoldableRow = Extract<
  TreeRow,
  {
    kind:
      | "group"
      | "automation"
      | "task"
      | "run"
      | "variants"
      | "step"
      | "session";
  }
>;

type TopRow = Extract<
  TreeRow,
  { kind: "label" | "group" | "task" | "automation" }
>;

const ARROW_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

export function isArrowKey(key: string): key is ArrowKey {
  return ARROW_KEYS.has(key);
}

export function moveSelection(
  rows: readonly TreeRow[],
  move: { selected: string | null; key: ArrowKey },
): TreeMove {
  const items = rows.filter((row) => row.kind !== "label");
  const at = items.findIndex((row) => row.key === move.selected);
  const current = items[at];
  if (current === undefined) {
    const first = items.find(({ kind }) => kind !== "group") ?? items[0];
    return { selected: first?.key ?? null, expand: null, collapse: null };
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

export function foldable(row: TreeRow): row is FoldableRow {
  return (
    row.kind === "group" ||
    row.kind === "task" ||
    row.kind === "run" ||
    row.kind === "variants" ||
    ((row.kind === "automation" ||
      row.kind === "step" ||
      row.kind === "session") &&
      row.expanded !== null)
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
  row: Exclude<FoldableRow, { kind: "group" | "automation" }>,
  {
    selected,
    rows = [],
  }: { selected: string | null; rows?: readonly TreeRow[] },
): TreeMove {
  if (row.expanded !== true) {
    return { selected, expand: row.key, collapse: null };
  }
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

function isTop(row: TreeRow): row is TopRow {
  return (
    row.kind === "label" ||
    row.kind === "group" ||
    row.kind === "task" ||
    row.kind === "automation"
  );
}

function parentOf(row: Exclude<TreeRow, TopRow>): string {
  switch (row.kind) {
    case "occurrence":
    case "more-runs":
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
  const isOpen = "expanded" in row && row.expanded === true;
  if (isOpen || isTop(row)) {
    return {
      selected: row.key,
      expand: null,
      collapse: isOpen ? row.key : null,
    };
  }
  const parent = parentOf(row);
  return { selected: parent, expand: null, collapse: parent };
}

export function playsSession(row: TreeRow): boolean {
  return (
    row.kind === "session" ||
    (row.kind === "variant" && row.open?.kind === "session")
  );
}

export function opensRowMenu(
  row: TreeRow,
): row is Extract<
  TreeRow,
  { kind: "task" | "run" | "session" | "variant" | "occurrence" }
> {
  return (
    row.kind === "task" ||
    row.kind === "run" ||
    row.kind === "occurrence" ||
    playsSession(row)
  );
}

export function inAutomations(row: TreeRow): row is AutomationTreeRow {
  return (
    row.kind === "automation" ||
    row.kind === "occurrence" ||
    row.kind === "more-runs"
  );
}
