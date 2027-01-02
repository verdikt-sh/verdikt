import type {
  MoveTaskInput,
  Occurrence,
  RenameTaskInput,
  TaskRun,
} from "@repo/sdk";
import { Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { SessionRename } from "~/api/session-title.mutations";
import { VirtualList } from "~/components/virtual-list";
import { AutomationsRow } from "~/features/sidebar/components/automations-row";
import { GroupRow } from "~/features/sidebar/components/group-row";
import { NewSessionRow } from "~/features/sidebar/components/new-session-row";
import { PhaseRow } from "~/features/sidebar/components/phase-row";
import { RunRow } from "~/features/sidebar/components/run-row";
import { SessionRow } from "~/features/sidebar/components/session-row";
import { StepRow } from "~/features/sidebar/components/step-row";
import { TaskRow } from "~/features/sidebar/components/task-row";
import {
  VariantRow,
  VariantsRow,
} from "~/features/sidebar/components/variant-row";
import { pressesRowShortcut } from "~/features/sidebar/lib/row-shortcut";
import { dropLine, dropTarget } from "~/features/sidebar/lib/tree-drop";
import {
  foldable,
  isArrowKey,
  moveSelection,
  toggleTask,
  type TreeMove,
  inAutomations,
  opensRowMenu,
  playsSession,
} from "~/features/sidebar/lib/tree-moves";
import { rowHeight, type TreeRow } from "~/features/sidebar/lib/tree-rows";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";

type TaskTreeProps = {
  rows: readonly TreeRow[];
  notSent: ReadonlySet<string>;
  selected: string | null;
  newSessionDisabledReason: string | null;
  renaming: string | null;
  menu: string | null;
  onNavigate: (move: TreeMove) => void;
  onFold: (row: GroupFold) => void;
  onAutomationOpen: (automationId: string) => void;
  onHeldRunOpen: (run: Occurrence) => void;
  onRenameStart: (key: string) => void;
  onRenameEnd: (key: string) => void;
  onRename: (rename: SessionRename) => void;
  onTaskRename: (rename: RenameTaskInput) => void;
  onMenu: (point: RowMenuPoint) => void;
  onMarkUnread: (key: string) => void;
  onSessionFocus: (sessionId: string) => boolean;
  onSessionWake: (place: SessionPlace, at: number) => void;
  onSessionOpen: (place: SessionPlace) => void;
  onSessionOpenAgain: (sessionId: string) => void;
  onVariantOpen: (place: SessionPlace) => void;
  onRunOpen: (run: TaskRun) => void;
  onStepOpen: (place: StepPlace) => void;
  onPhaseOpen: (place: PhasePlace) => void;
  onOpen: (taskId: string) => void;
  onMove: (move: MoveTaskInput) => void;
};

export type GroupFold = { key: string; expanded: boolean };

type SessionPlace = { taskId: string; sessionId: string };

type StepPlace = { taskId: string; runId: string; seq: number };

type PhasePlace = SessionPlace & { phase: number };

type PendingWake = { key: string; timer: ReturnType<typeof setTimeout> };

const WAKE_DELAY_MS = 300;

function placeOf(row: Extract<TreeRow, { kind: "session" }>): SessionPlace {
  return { taskId: row.taskId, sessionId: row.session.id };
}

function rowKey(row: TreeRow): string {
  return row.key;
}

function sameDrop(a: MoveTaskInput | null, b: MoveTaskInput | null): boolean {
  return a?.taskId === b?.taskId && a?.beforeTaskId === b?.beforeTaskId;
}

function inField(target: EventTarget): boolean {
  return target instanceof Element && target.closest("input") !== null;
}

function opensMenu(event: React.MouseEvent): boolean {
  return event.button === 2 || (event.button === 0 && event.ctrlKey);
}

function keepFocusOnMenuPress(event: React.MouseEvent<HTMLDivElement>): void {
  if (opensMenu(event) && !inField(event.target)) event.preventDefault();
}

function folds(
  row: TreeRow,
): row is Extract<TreeRow, { kind: "run" | "variants" | "step" | "session" }> {
  return (
    row.kind !== "task" &&
    row.kind !== "group" &&
    row.kind !== "automation" &&
    foldable(row)
  );
}

function onChevron(target: EventTarget): boolean {
  return target instanceof Element && target.closest("[data-chevron]") !== null;
}

function groupFoldAt(row: TreeRow, target: EventTarget): GroupFold | null {
  if (row.kind === "group") return row;
  return row.kind === "automation" && row.expanded !== null && onChevron(target)
    ? { key: row.key, expanded: row.expanded }
    : null;
}

function onlySelects(row: TreeRow): boolean {
  return row.kind !== "task" && row.kind !== "run" && row.kind !== "variants";
}

export function TaskTree({
  rows,
  notSent,
  selected,
  newSessionDisabledReason,
  renaming,
  menu,
  onNavigate,
  onFold,
  onAutomationOpen,
  onHeldRunOpen,
  onRenameStart,
  onRenameEnd,
  onRename,
  onTaskRename,
  onMenu,
  onMarkUnread,
  onSessionFocus,
  onSessionWake,
  onSessionOpen,
  onSessionOpenAgain,
  onVariantOpen,
  onRunOpen,
  onStepOpen,
  onPhaseOpen,
  onOpen,
  onMove,
}: TaskTreeProps) {
  const waking = useRef<PendingWake | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<MoveTaskInput | null>(null);
  const active = rows.some((row) => row.key === selected) ? selected : null;
  const line = drop === null ? null : dropLine(rows, drop);

  const cancelWake = (): void => {
    clearTimeout(waking.current?.timer);
    waking.current = null;
  };

  useEffect(() => {
    if (waking.current !== null && waking.current.key !== selected) {
      clearTimeout(waking.current.timer);
      waking.current = null;
    }
  }, [selected]);

  useEffect(
    () => () => {
      clearTimeout(waking.current?.timer);
    },
    [],
  );

  const rowAt = (target: EventTarget): TreeRow | null => {
    if (!(target instanceof Element)) return null;
    const key = target.closest("[data-row-key]")?.getAttribute("data-row-key");
    return rows.find((row) => row.key === key) ?? null;
  };

  const onClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const row = rowAt(event.target);
    if (row === null || row.kind === "label") return;
    const fold = groupFoldAt(row, event.target);
    if (fold !== null) {
      event.currentTarget.focus({ preventScroll: true });
      cancelWake();
      onFold(fold);
      return;
    }
    if (row.kind === "variants" || (folds(row) && onChevron(event.target))) {
      event.currentTarget.focus({ preventScroll: true });
      cancelWake();
      onNavigate(toggleTask(row, { selected: active, rows }));
      return;
    }
    if (row.kind !== "session" || !onSessionFocus(row.session.id)) {
      event.currentTarget.focus({ preventScroll: true });
    }
    cancelWake();
    if (row.kind === "session" && event.detail < 2) {
      const place = placeOf(row);
      const at = Date.now();
      const timer = setTimeout(() => {
        waking.current = null;
        onSessionWake(place, at);
      }, WAKE_DELAY_MS);
      waking.current = { key: row.key, timer };
    }
    if (row.kind === "session") onSessionOpenAgain(row.session.id);
    if (onlySelects(row)) {
      onNavigate({ selected: row.key, expand: null, collapse: null });
    } else if (row.kind === "task" && onChevron(event.target)) {
      onNavigate(toggleTask(row, { selected: active, rows }));
    } else {
      onNavigate({ selected: row.key, expand: row.key, collapse: null });
    }
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const row = rowAt(event.target);
    cancelWake();
    if (row?.kind === "session") onRenameStart(row.key);
  };

  const onContextMenu = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (inField(event.target)) return;
    event.preventDefault();
    cancelWake();
    const row = rowAt(event.target);
    if (row === null || !opensRowMenu(row)) return;
    onMenu({ key: row.key, x: event.clientX, y: event.clientY });
  };

  const openVariant = ({
    taskId,
    runId,
    open,
  }: Extract<TreeRow, { kind: "variant" }>): void => {
    if (open?.kind === "session") {
      onVariantOpen({ taskId, sessionId: open.sessionId });
    } else if (open?.kind === "step") {
      onStepOpen({ taskId, runId, seq: open.seq });
    }
  };

  const openTop = (row: TreeRow): boolean => {
    if (row.kind === "task") {
      onOpen(row.task.id);
    } else if (row.kind === "group") {
      onFold(row);
    } else if (row.kind === "automation") {
      if (row.saved) onAutomationOpen(row.automation.id);
    } else if (row.kind === "more-runs") {
      onAutomationOpen(row.automationId);
    } else if (row.kind === "occurrence") {
      if (row.task === null) onHeldRunOpen(row.occurrence);
      else onOpen(row.task.id);
    } else {
      return false;
    }
    return true;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const { key } = event;
    if (pressesRowShortcut(event, "mark-unread")) {
      const row = rows.find((candidate) => candidate.key === active);
      if (row === undefined || !playsSession(row)) return;
      event.preventDefault();
      onMarkUnread(row.key);
      return;
    }
    if (key === "Enter") {
      const row = rows.find((candidate) => candidate.key === active);
      if (row !== undefined && openTop(row)) return;
      if (row?.kind === "run") {
        onRunOpen(row.run);
        return;
      }
      if (row?.kind === "step") {
        onStepOpen({ taskId: row.taskId, runId: row.runId, seq: row.step.seq });
        return;
      }
      if (row?.kind === "variants") {
        onNavigate(toggleTask(row, { selected: active, rows }));
        return;
      }
      if (row?.kind === "variant") {
        openVariant(row);
        return;
      }
      if (row?.kind === "phase") {
        onPhaseOpen({
          taskId: row.taskId,
          sessionId: row.sessionId,
          phase: row.phase.index,
        });
        return;
      }
      if (row?.kind !== "session") return;
      cancelWake();
      onSessionOpen(placeOf(row));
      onSessionOpenAgain(row.session.id);
      onSessionFocus(row.session.id);
      return;
    }
    if (!isArrowKey(key)) return;
    cancelWake();
    event.preventDefault();
    const move = moveSelection(rows, { selected: active, key });
    onNavigate(move);
  };

  const endDrag = (): void => {
    setDragged(null);
    setDrop(null);
  };

  const onDragStart = (event: React.DragEvent<HTMLDivElement>): void => {
    const row = rowAt(event.target);
    if (row?.kind !== "task") {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.task.title);
    setDragged(row.key);
  };

  const onDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    if (dragged === null) return;
    const tree = event.currentTarget;
    const offsetTop =
      event.clientY - tree.getBoundingClientRect().top + tree.scrollTop;
    const target = dropTarget(rows, { dragged, offsetTop });
    if (!sameDrop(target, drop)) setDrop(target);
    if (target === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  const onDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    const into = event.relatedTarget;
    if (into instanceof Node && event.currentTarget.contains(into)) return;
    setDrop(null);
  };

  const onDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (drop !== null) onMove(drop);
    endDrag();
  };

  const renderRow = (row: TreeRow): React.ReactNode => {
    const edge = line?.key === row.key ? line.edge : null;
    if (inAutomations(row)) {
      return (
        <AutomationsRow
          row={row}
          selected={row.key === active}
          menu={row.key === menu}
        />
      );
    }
    switch (row.kind) {
      case "group":
        return <GroupRow row={row} selected={row.key === active} />;
      case "label":
        return (
          <div
            role="presentation"
            className="flex h-full items-end gap-1 px-2 pb-1.5 text-label text-muted-foreground"
          >
            {row.key === "label:picked-up" && (
              <Lock aria-hidden="true" className="mb-px size-3" />
            )}
            {row.text}
          </div>
        );
      case "task":
        return (
          <TaskRow
            row={row}
            notSent={notSent.has(row.task.id)}
            selected={row.key === active}
            dragging={row.key === dragged}
            drop={edge}
            menu={row.key === menu}
            renaming={row.key === renaming}
            onRename={(title) => {
              onTaskRename({ taskId: row.task.id, title });
            }}
            onRenameEnd={() => {
              onRenameEnd(row.key);
            }}
          />
        );
      case "session":
        return (
          <SessionRow
            row={row}
            selected={row.key === active}
            drop={edge === "bottom" ? edge : null}
            menu={row.key === menu}
            renaming={row.key === renaming}
            onRename={(title) => {
              onRename({
                taskId: row.taskId,
                sessionId: row.session.id,
                title,
              });
            }}
            onRenameEnd={() => {
              onRenameEnd(row.key);
            }}
            onRenamed={() => onSessionFocus(row.session.id)}
          />
        );
      case "run":
        return (
          <RunRow
            row={row}
            selected={row.key === active}
            menu={row.key === menu}
            drop={edge === "bottom" ? edge : null}
          />
        );
      case "step":
        return (
          <StepRow
            row={row}
            selected={row.key === active}
            drop={edge === "bottom" ? edge : null}
          />
        );
      case "variants":
        return <VariantsRow row={row} selected={row.key === active} />;
      case "variant":
        return <VariantRow row={row} selected={row.key === active} />;
      case "phase":
        return (
          <PhaseRow
            row={row}
            selected={row.key === active}
            drop={edge === "bottom" ? edge : null}
          />
        );
      case "new-session":
        return (
          <NewSessionRow
            row={row}
            selected={row.key === active}
            disabledReason={newSessionDisabledReason}
            drop={edge === "bottom" ? edge : null}
          />
        );
    }
  };

  return (
    <VirtualList
      rows={rows}
      rowKey={rowKey}
      rowHeight={rowHeight}
      keepMounted={[active, dragged, renaming].filter((key) => key !== null)}
      keepVisible={active}
      renderRow={renderRow}
      role="tree"
      aria-label="Tasks"
      tabIndex={0}
      aria-activedescendant={active === null ? undefined : `row-${active}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onMouseDown={keepFocusOnMenuPress}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={endDrag}
      className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-3 outline-none"
    />
  );
}
