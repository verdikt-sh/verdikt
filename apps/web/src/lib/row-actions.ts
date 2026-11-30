import type { Session, SessionStatus, Task, TaskRunning } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { readSessionStatus } from "~/hooks/use-session-statuses";
import { readTaskRunning } from "~/hooks/use-task-running";
import { readsOff, readsPaused } from "~/lib/missing-worktree";
import type { OpenInMenu } from "~/lib/open-in-menu";

export type RowTarget =
  | { kind: "task"; task: Task }
  | { kind: "session"; task: Task; session: Session };

export type RowActionId =
  | "open-in"
  | "open-in-finder"
  | "turn"
  | "turn-off"
  | "pin"
  | "rename"
  | "mark-unread"
  | "copy-branch"
  | "archive";

export type RowAction = {
  id: RowActionId;
  label: string;
  shortcut: ShortcutId | null;
  disabled: boolean;
  detail: string | null;
};

export type RowContext = {
  agentLaunchBlock: string | null;
  shownSessionId: string | null;
  statusOf: (session: Session) => SessionStatus;
  runningOf: (taskId: string) => TaskRunning | undefined;
  surface: "row-menu" | "command-menu";
  openIn: OpenInMenu | null;
};

export type RowPlace = Pick<
  RowContext,
  "surface" | "shownSessionId" | "openIn"
>;

export function rowContextOf(
  place: RowPlace,
  agentLaunchBlock: string | null,
): RowContext {
  return {
    ...place,
    agentLaunchBlock,
    statusOf: readSessionStatus,
    runningOf: readTaskRunning,
  };
}

function currentSession(
  task: Task,
  shownSessionId: string | null,
): Session | null {
  const shown = task.sessions.find((session) => session.id === shownSessionId);
  if (shown !== undefined) return shown;
  return task.sessions.reduce<Session | null>(
    (latest, session) =>
      latest === null ||
      Date.parse(session.lastActiveAt) > Date.parse(latest.lastActiveAt)
        ? session
        : latest,
    null,
  );
}

export function sessionToMark(
  target: RowTarget,
  shownSessionId: string | null,
): Session | null {
  return target.kind === "session"
    ? target.session
    : currentSession(target.task, shownSessionId);
}

function turnOffPausedActions(
  target: RowTarget,
  context: RowContext,
): RowAction[] {
  if (
    target.kind !== "task" ||
    !readsPaused(target.task, context.runningOf(target.task.id))
  ) {
    return [];
  }
  return [
    {
      id: "turn-off",
      label: "Turn off",
      shortcut: null,
      disabled: false,
      detail: null,
    },
  ];
}

function turnLabel(off: boolean, paused: boolean): string {
  if (paused) return "Resume";
  return off ? "Turn on" : "Turn off";
}

function turnAction(target: RowTarget, context: RowContext): RowAction {
  const blocked = context.agentLaunchBlock !== null;
  if (target.kind === "task") {
    const running = context.runningOf(target.task.id);
    const off = readsOff(target.task, running);
    return {
      id: "turn",
      label: turnLabel(off, readsPaused(target.task, running)),
      shortcut: null,
      disabled: off && blocked,
      detail: null,
    };
  }
  const off = target.session.state === "off";
  return {
    id: "turn",
    label: off ? "Resume" : "Turn off",
    shortcut: null,
    disabled: off && (blocked || target.session.conversationMissing),
    detail: null,
  };
}

function pinActions(target: RowTarget): RowAction[] {
  if (target.kind === "session") return [];
  return [
    {
      id: "pin",
      label: target.task.pinned ? "Unpin" : "Pin",
      shortcut: null,
      disabled: false,
      detail: null,
    },
  ];
}

function openInActions(openIn: OpenInMenu | null): RowAction[] {
  const name = openIn?.editorShortcutName ?? null;
  return [
    {
      id: "open-in",
      label: name === null ? "Open in" : `Open in ${name}`,
      shortcut: "open-in-editor",
      disabled: (openIn?.editorShortcutId ?? null) === null,
      detail: null,
    },
    {
      id: "open-in-finder",
      label: "Open in Finder",
      shortcut: "open-in-finder",
      disabled: (openIn?.finderShortcutId ?? null) === null,
      detail: null,
    },
  ];
}

function copyBranchAction(target: RowTarget): RowAction {
  return {
    id: "copy-branch",
    label: "Copy branch name",
    shortcut: null,
    disabled: target.task.branch === null,
    detail: target.task.branch,
  };
}

function markedSession(target: RowTarget, context: RowContext): Session | null {
  if (context.surface === "command-menu" && context.shownSessionId === null) {
    return null;
  }
  return sessionToMark(target, context.shownSessionId);
}

function markUnreadAction(target: RowTarget, context: RowContext): RowAction {
  const session = markedSession(target, context);
  return {
    id: "mark-unread",
    label: "Mark as unread",
    shortcut: "mark-unread",
    disabled: session === null || context.statusOf(session) === "unread",
    detail: session?.title ?? null,
  };
}

export function canArchive(task: Task): boolean {
  return task.worktree.status !== "creating";
}

function archiveLabel(target: RowTarget, context: RowContext): string | null {
  if (target.kind === "session") {
    return context.surface === "row-menu" ? "Archive session" : null;
  }
  if (!canArchive(target.task)) return null;
  return context.surface === "command-menu" ? "Archive…" : "Archive";
}

function archiveActions(target: RowTarget, context: RowContext): RowAction[] {
  const label = archiveLabel(target, context);
  if (label === null) return [];
  return [
    { id: "archive", label, shortcut: null, disabled: false, detail: null },
  ];
}

function pickedUpTaskActions(
  target: RowTarget,
  context: RowContext,
): RowAction[] {
  const marked = markUnreadAction(target, context);
  if (context.surface === "row-menu") {
    return [marked];
  }
  return [...openInActions(context.openIn), marked, copyBranchAction(target)];
}

export function rowActions(
  target: RowTarget,
  context: RowContext,
): RowAction[] {
  if (target.kind === "task" && target.task.pickedUp !== null) {
    return pickedUpTaskActions(target, context);
  }
  const shared: RowAction[] = [
    turnAction(target, context),
    ...turnOffPausedActions(target, context),
    ...pinActions(target),
    {
      id: "rename",
      label: "Rename",
      shortcut: null,
      disabled: false,
      detail: null,
    },
    markUnreadAction(target, context),
  ];
  if (context.surface === "row-menu") {
    return [...shared, ...archiveActions(target, context)];
  }
  return [
    ...openInActions(context.openIn),
    ...shared,
    copyBranchAction(target),
    ...archiveActions(target, context),
  ];
}
