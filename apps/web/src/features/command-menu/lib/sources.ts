import type {
  ArchivedList,
  ArchivedSession,
  ArchivedTask,
  FlowSummary,
  ToolGroups,
  Session,
  Task,
} from "@repo/sdk";
import type { Keymap, ShortcutId } from "@repo/sdk/electron-bridge";
import type { NavigateOptions, RegisteredRouter } from "@tanstack/react-router";
import {
  Folder,
  type LucideIcon,
  SquareTerminal,
  Workflow,
} from "lucide-react";

import type { SpaceChoices } from "~/features/command-menu/lib/switch-source";
import type { CopyChoice } from "~/hooks/use-document-copy";
import type { FlowEntries } from "~/hooks/use-flow-entries";
import type { RunRowAction } from "~/hooks/use-row-actions";
import {
  type ListedSession,
  openSessionAgain,
} from "~/hooks/use-session-statuses";
import {
  type ArchivedConversation,
  archivedConversationsOf,
  writtenNameOf,
} from "~/lib/archived-conversation";
import type { Candidate, Hit, Searchable, Span } from "~/lib/match";
import { type Place, samePlace } from "~/lib/recent-places";
import type { RowContext } from "~/lib/row-actions";
import { askWake } from "~/lib/session-wake";
import { actsWhereFocused } from "~/lib/shortcut-keys";
import { taskLanding } from "~/lib/task-landing";
import { askTerminalOf } from "~/lib/terminal-focus";

export type MenuEffects = {
  go: <const To extends string | undefined>(
    destination: NavigateOptions<RegisteredRouter, string, To>,
  ) => Promise<RunOutcome>;
  runRowAction: RunRowAction<Promise<RunOutcome>>;
  fireShortcut: (id: ShortcutId) => Promise<RunOutcome>;
  switchTo: (space: string | null) => Promise<RunOutcome>;
  opener: HTMLElement | null;
};

export type RunOutcome = "navigated" | "stayed" | "opened";

export type Label = { text: string; marks: readonly Span[] };

export type End =
  | { kind: "shortcut"; shortcut: ShortcutId }
  | { kind: "status"; session: ListedSession }
  | { kind: "note"; text: string }
  | { kind: "action"; text: string };

export type MenuItem = {
  id: string;
  icon: LucideIcon;
  name: Label;
  context: Label | null;
  end: End | null;
  disabled: boolean;
  faded: boolean;
  run: (effects: MenuEffects) => Promise<RunOutcome>;
};

export type Source<Row extends object> = Searchable<Row> & {
  heading: string;
  resting: readonly Row[];
  present: (hit: Hit<Row>) => MenuItem;
};

type FixedList<Row extends object> = Pick<
  Source<Row>,
  "heading" | "rows" | "candidate" | "present"
> &
  Partial<Pick<Source<Row>, "cap" | "resting">>;

export type ShownDocument = {
  name: string;
  choices: readonly CopyChoice[];
};

export type MenuContext = {
  tasks: readonly Task[];
  archived: ArchivedList | null;
  onScreen: Place | null;
  recent: readonly Place[];
  rowContext: RowContext;
  labels: boolean;
  shownDocument: ShownDocument | null;
  spaces: SpaceChoices;
  flow: FlowEntries | null;
  flows: readonly FlowSummary[];
  tools: ToolGroups | null;
  keymap: Keymap | null;
};

type TaskRow = { kind: "task"; task: Task; activity: number };

type SessionRow = {
  kind: "session";
  task: Task;
  session: Session;
  activity: number;
};

type PlaceRow = TaskRow | SessionRow;

type ArchivedRow =
  | { kind: "task"; task: ArchivedTask }
  | { kind: "conversation"; conversation: ArchivedConversation }
  | { kind: "session"; session: ArchivedSession };

type RowsOfTask = {
  taskRow: TaskRow;
  sessions: ReadonlyMap<string, SessionRow>;
};

type TaskSources = {
  tasks: Source<TaskRow>;
  sessions: Source<SessionRow>;
  byTaskId: ReadonlyMap<string, RowsOfTask>;
};

const ARCHIVED_ICONS = {
  task: Folder,
  conversation: Workflow,
  session: SquareTerminal,
} as const satisfies Record<ArchivedRow["kind"], LucideIcon>;

const RECENT_SHOWN = 4;

const ARCHIVED_SHOWN = 4;

const NO_ROWS: readonly never[] = [];

const sourcesByList = new WeakMap<readonly Task[], TaskSources>();

const rowsByTask = new WeakMap<Task, RowsOfTask>();

const rowsByArchive = new WeakMap<ArchivedList, readonly ArchivedRow[]>();

function notFavoured(): boolean {
  return false;
}

function noActivity(): number {
  return 0;
}

export function shortcutEnd(shortcut: ShortcutId | null): End | null {
  return shortcut === null || actsWhereFocused(shortcut)
    ? null
    : { kind: "shortcut", shortcut };
}

export function fixedSource<Row extends object>(
  list: FixedList<Row>,
): Source<Row> {
  return {
    cap: list.rows.length,
    resting: list.rows,
    favoured: notFavoured,
    activity: noActivity,
    ...list,
  };
}

function activityOfRow(row: PlaceRow): number {
  return row.activity;
}

function presentTask({ row, nameMarks }: Hit<TaskRow>): MenuItem {
  const { task } = row;
  return {
    id: `task:${task.id}`,
    icon: Folder,
    name: { text: task.title, marks: nameMarks },
    context: null,
    end: { kind: "note", text: task.repoName },
    disabled: false,
    faded: false,
    run: ({ go }) => go(taskLanding(task.id, task.sessions)),
  };
}

function endOf(session: Session): End {
  return session.state === "off"
    ? { kind: "note", text: "Off" }
    : {
        kind: "status",
        session: {
          id: session.id,
          status: session.status,
          markedUnread: session.markedUnread,
        },
      };
}

function presentSession({
  row,
  nameMarks,
  contextMarks,
}: Hit<SessionRow>): MenuItem {
  const { task, session } = row;
  return {
    id: `session:${session.id}`,
    icon: SquareTerminal,
    name: { text: session.title, marks: nameMarks },
    context: { text: task.title, marks: contextMarks },
    end: endOf(session),
    disabled: false,
    faded: false,
    run: ({ go }) => {
      const arrival = go({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId: task.id, sessionId: session.id },
      });
      askTerminalOf(session.id);
      openSessionAgain(session.id);
      askWake(session.id);
      return arrival;
    },
  };
}

function taskCandidate(row: TaskRow): Candidate {
  return { name: row.task.title, context: null };
}

function sessionCandidate(row: SessionRow): Candidate {
  return { name: row.session.title, context: row.task.title };
}

function rowsOf(task: Task): RowsOfTask {
  const known = rowsByTask.get(task);
  if (known !== undefined) {
    return known;
  }
  const sessions = new Map<string, SessionRow>();
  let activity = 0;
  for (const session of task.sessions) {
    const row: SessionRow = {
      kind: "session",
      task,
      session,
      activity: Date.parse(session.lastActiveAt),
    };
    sessions.set(session.id, row);
    activity = Math.max(activity, row.activity);
  }
  const rows: RowsOfTask = {
    taskRow: { kind: "task", task, activity },
    sessions,
  };
  rowsByTask.set(task, rows);
  return rows;
}

function buildTaskSources(tasks: readonly Task[]): TaskSources {
  const taskRows: TaskRow[] = [];
  const sessionRows: SessionRow[] = [];
  const byTaskId = new Map<string, RowsOfTask>();
  for (const task of tasks) {
    const rows = rowsOf(task);
    taskRows.push(rows.taskRow);
    sessionRows.push(...rows.sessions.values());
    byTaskId.set(task.id, rows);
  }
  return {
    tasks: {
      heading: "Tasks",
      cap: 5,
      rows: taskRows,
      resting: NO_ROWS,
      candidate: taskCandidate,
      favoured: notFavoured,
      activity: activityOfRow,
      present: presentTask,
    },
    sessions: {
      heading: "Sessions",
      cap: 4,
      rows: sessionRows,
      resting: NO_ROWS,
      candidate: sessionCandidate,
      favoured: notFavoured,
      activity: activityOfRow,
      present: presentSession,
    },
    byTaskId,
  };
}

function taskSources(tasks: readonly Task[]): TaskSources {
  const known = sourcesByList.get(tasks);
  if (known !== undefined) {
    return known;
  }
  const sources = buildTaskSources(tasks);
  sourcesByList.set(tasks, sources);
  return sources;
}

export function taskOnScreen({ tasks, onScreen }: MenuContext): Task | null {
  if (onScreen === null) {
    return null;
  }
  const rows = taskSources(tasks).byTaskId.get(onScreen.taskId);
  return rows === undefined ? null : rows.taskRow.task;
}

function isOnScreen(row: PlaceRow, onScreen: Place | null): boolean {
  return row.task.id === onScreen?.taskId;
}

export function tasksSource({ tasks, onScreen }: MenuContext): Source<TaskRow> {
  return {
    ...taskSources(tasks).tasks,
    favoured: (row) => isOnScreen(row, onScreen),
  };
}

export function sessionsSource({
  tasks,
  onScreen,
}: MenuContext): Source<SessionRow> {
  return {
    ...taskSources(tasks).sessions,
    favoured: (row) => isOnScreen(row, onScreen),
  };
}

function rowAt(
  byTaskId: ReadonlyMap<string, RowsOfTask>,
  place: Place,
): PlaceRow | null {
  const rows = byTaskId.get(place.taskId);
  if (rows === undefined) {
    return null;
  }
  return place.sessionId === null
    ? rows.taskRow
    : (rows.sessions.get(place.sessionId) ?? null);
}

function recentRows({ tasks, onScreen, recent }: MenuContext): PlaceRow[] {
  const { byTaskId } = taskSources(tasks);
  const rows: PlaceRow[] = [];
  for (const place of recent) {
    if (rows.length === RECENT_SHOWN) {
      break;
    }
    const row = samePlace(place, onScreen) ? null : rowAt(byTaskId, place);
    if (row !== null) {
      rows.push(row);
    }
  }
  return rows;
}

function placeCandidate(row: PlaceRow): Candidate {
  return {
    name: row.kind === "task" ? row.task.title : row.session.title,
    context: null,
  };
}

function presentPlace(hit: Hit<PlaceRow>): MenuItem {
  const { row } = hit;
  const item =
    row.kind === "task"
      ? presentTask({ ...hit, row })
      : presentSession({ ...hit, row });
  return { ...item, id: `recent:${item.id}` };
}

export function recentSource(context: MenuContext): Source<PlaceRow> {
  return {
    heading: "Recent",
    cap: RECENT_SHOWN,
    rows: NO_ROWS,
    resting: recentRows(context),
    candidate: placeCandidate,
    favoured: notFavoured,
    activity: activityOfRow,
    present: presentPlace,
  };
}

function archivedRowsOf(archived: ArchivedList): readonly ArchivedRow[] {
  const known = rowsByArchive.get(archived);
  if (known !== undefined) {
    return known;
  }
  const rows: readonly ArchivedRow[] = [
    ...archived.tasks.map((task) => ({ kind: "task" as const, task })),
    ...archivedConversationsOf(archived).map((conversation) => ({
      kind: "conversation" as const,
      conversation,
    })),
    ...archived.sessions.map((session) => ({
      kind: "session" as const,
      session,
    })),
  ];
  rowsByArchive.set(archived, rows);
  return rows;
}

function archivedCandidate(row: ArchivedRow): Candidate {
  switch (row.kind) {
    case "task":
      return { name: row.task.title, context: null };
    case "conversation":
      return {
        name: row.conversation.request,
        context: writtenNameOf(row.conversation),
      };
    case "session":
      return { name: row.session.title, context: row.session.taskTitle };
  }
}

function archivedOf(row: ArchivedRow): { id: string; archivedAt: string } {
  switch (row.kind) {
    case "task":
      return row.task;
    case "conversation":
      return row.conversation;
    case "session":
      return row.session;
  }
}

function archivedActivity(row: ArchivedRow): number {
  return Date.parse(archivedOf(row).archivedAt);
}

function presentArchived({
  row,
  nameMarks,
  contextMarks,
}: Hit<ArchivedRow>): MenuItem {
  const { name, context } = archivedCandidate(row);
  return {
    id: `archived:${row.kind}:${archivedOf(row).id}`,
    icon: ARCHIVED_ICONS[row.kind],
    name: { text: name, marks: nameMarks },
    context: context === null ? null : { text: context, marks: contextMarks },
    end: { kind: "note", text: "Archived" },
    disabled: false,
    faded: true,
    run: ({ go }) => go({ to: "/archived", search: { aq: name } }),
  };
}

export function archivedSource({ archived }: MenuContext): Source<ArchivedRow> {
  return {
    heading: "Archived",
    cap: ARCHIVED_SHOWN,
    rows: archived === null ? NO_ROWS : archivedRowsOf(archived),
    resting: NO_ROWS,
    candidate: archivedCandidate,
    favoured: notFavoured,
    activity: archivedActivity,
    present: presentArchived,
  };
}
