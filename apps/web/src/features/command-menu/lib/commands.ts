import type { Task } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { type QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  FastForward,
  type LucideIcon,
  Plus,
  SquarePen,
  Tag,
  Workflow,
} from "lucide-react";

import { clearedShortcutsSource } from "~/features/command-menu/lib/cleared-shortcuts-source";
import { flowsSource } from "~/features/command-menu/lib/flows-source";
import {
  pagesSource,
  settingsSource,
} from "~/features/command-menu/lib/pages-source";
import {
  namesTheReport,
  reportSource,
} from "~/features/command-menu/lib/report-source";
import {
  archivedSource,
  fixedSource,
  type MenuContext,
  type MenuEffects,
  type MenuItem,
  recentSource,
  type RunOutcome,
  type Source,
  sessionsSource,
  shortcutEnd,
  taskOnScreen,
  tasksSource,
} from "~/features/command-menu/lib/sources";
import {
  type SpaceChoices,
  switchSource,
} from "~/features/command-menu/lib/switch-source";
import { toolsSource } from "~/features/command-menu/lib/tools-source";
import type { CopyChoice } from "~/hooks/use-document-copy";
import type { FlowEntry } from "~/lib/flow-entries";
import { taskListQuery } from "~/lib/host-queries";
import { type Candidate, type Hit, prepare, search } from "~/lib/match";
import type { OpenInMenu } from "~/lib/open-in-menu";
import { takesNewSessions } from "~/lib/picked-up-task";
import { rowActionIcon } from "~/lib/row-action-icons";
import {
  type RowAction,
  type RowContext,
  rowActions,
  NO_UNREAD_COMMENTS,
  rowContextOf,
  type RowTarget,
} from "~/lib/row-actions";
import { whenIdle } from "~/lib/when-idle";

export type MenuGroup = {
  key: string;
  heading: string;
  items: readonly MenuItem[];
};

type CreateRow = {
  id: string;
  title: string;
  context: string | null;
  icon: LucideIcon;
  shortcut: ShortcutId | null;
  open: (effects: MenuEffects) => Promise<RunOutcome>;
};

type LabelRow = { kind: "label"; title: string };

type ActionRow = {
  kind: "action";
  target: RowTarget;
  action: RowAction;
  openIn: OpenInMenu | null;
};

type MenuLists = Pick<MenuContext, "tasks" | "archived">;

type Listing = {
  group: (query: string, context: MenuContext) => Omit<MenuGroup, "key">;
  prepare: (context: MenuContext, more: () => boolean) => boolean;
};

const SLICE_MS = 8;

const AGENT_MISSING = "Needs a coding agent";

const NEW_TASK: CreateRow = {
  id: "create:task",
  title: "New task",
  context: null,
  icon: SquarePen,
  shortcut: "new-task",
  open: ({ go }) => go({ to: "/new-task" }),
};

const LABEL_THIS_TASK: LabelRow = { kind: "label", title: "Label this task" };

const RESTING_ROW_CONTEXT: RowContext = rowContextOf(
  {
    surface: "command-menu",
    shownSessionId: null,
    openIn: null,
    unreadCommentsOf: NO_UNREAD_COMMENTS,
  },
  { any: null, of: () => null },
);

const ONLY_NEW_TASK: readonly CreateRow[] = [NEW_TASK];

const NO_CHOICES: readonly CopyChoice[] = [];

const NO_FLOW_ENTRIES: readonly FlowEntry[] = [];

const NO_SPACES: SpaceChoices = {
  organisations: [],
  current: null,
};

const createRowsByTask = new WeakMap<Task, readonly CreateRow[]>();

const LISTINGS: readonly Listing[] = [
  listingOf(flowsSource),
  listingOf(toolsSource),
  listingOf(recentSource),
  listingOf(flowSource),
  listingOf(tasksSource),
  listingOf(sessionsSource),
  listingOf(archivedSource),
  listingOf(() => pagesSource),
  listingOf(createSource),
  listingOf(actionsSource),
  listingOf(() => settingsSource),
  listingOf(documentSource),
  listingOf(clearedShortcutsSource),
  listingOf(switchSource),
  listingOf(reportSource),
];

export function menuGroups(
  query: string,
  context: MenuContext,
): readonly MenuGroup[] {
  const groups = LISTINGS.map((listing, index) => ({
    key: String(index),
    ...listing.group(query, context),
  })).filter((group) => group.items.length > 0);
  const report = groups.find(({ items }) => namesTheReport(items));
  return report === undefined
    ? groups
    : [report, ...groups.filter((group) => group !== report)];
}

export function preparedWithin(lists: MenuLists, ms: number): boolean {
  const end = performance.now() + ms;
  return prepareSlice(restingContextOf(lists), () => performance.now() < end);
}

export function prepareWhenIdle(
  lists: MenuLists,
  onPrepared: () => void,
): () => void {
  const context = restingContextOf(lists);
  const pending = { cancel: () => {} };
  const slice = () => {
    const end = performance.now() + SLICE_MS;
    if (prepareSlice(context, () => performance.now() < end)) {
      onPrepared();
    } else {
      pending.cancel = whenIdle(slice);
    }
  };
  pending.cancel = whenIdle(slice);
  return () => {
    pending.cancel();
  };
}

export function keepMenuPrepared(queryClient: QueryClient): () => void {
  const observer = new QueryObserver(queryClient, {
    ...taskListQuery(),
    enabled: false,
  });
  const preparing: { tasks: readonly Task[] | undefined; stop: () => void } = {
    tasks: undefined,
    stop: () => {},
  };
  const prepareList = (tasks: readonly Task[] | undefined) => {
    if (tasks === undefined || tasks === preparing.tasks) {
      return;
    }
    preparing.stop();
    preparing.tasks = tasks;
    preparing.stop = prepareWhenIdle(
      { tasks, archived: null },
      () => undefined,
    );
  };
  prepareList(observer.getCurrentResult().data?.tasks);
  const unsubscribe = observer.subscribe((result) => {
    prepareList(result.data?.tasks);
  });
  return () => {
    unsubscribe();
    preparing.stop();
  };
}

function restingContextOf({ tasks, archived }: MenuLists): MenuContext {
  return {
    tasks,
    archived,
    onScreen: null,
    recent: [],
    rowContext: RESTING_ROW_CONTEXT,
    labels: false,
    shownDocument: null,
    spaces: NO_SPACES,
    flow: null,
    flows: [],
    tools: null,
    keymap: null,
  };
}

function prepareSlice(context: MenuContext, more: () => boolean): boolean {
  return LISTINGS.every((listing) => listing.prepare(context, more));
}

function listingOf<Row extends object>(
  sourceOf: (context: MenuContext) => Source<Row>,
): Listing {
  return {
    group: (query, context) => {
      const source = sourceOf(context);
      return {
        heading: source.heading,
        items: hitsOf(source, query).map((hit) => source.present(hit)),
      };
    },
    prepare: (context, more) => prepare(sourceOf(context), more),
  };
}

function hitsOf<Row extends object>(
  source: Source<Row>,
  query: string,
): readonly Hit<Row>[] {
  if (query.trim() === "") {
    return source.resting.map((row) => ({
      row,
      nameMarks: [],
      contextMarks: [],
    }));
  }
  return search(source, query).hits;
}

function createRowsOf(task: Task | null): readonly CreateRow[] {
  if (task === null || !takesNewSessions(task)) {
    return ONLY_NEW_TASK;
  }
  const known = createRowsByTask.get(task);
  if (known !== undefined) {
    return known;
  }
  const rows: readonly CreateRow[] = [
    NEW_TASK,
    {
      id: "create:session",
      title: "New session",
      context: `in ${task.title}`,
      icon: Plus,
      shortcut: null,
      open: ({ go }) =>
        go({
          to: "/tasks/$taskId/new-session",
          params: { taskId: task.id },
        }),
    },
  ];
  createRowsByTask.set(task, rows);
  return rows;
}

function createCandidate(row: CreateRow): Candidate {
  return { name: row.title, context: null };
}

function actionCandidate(row: ActionRow | LabelRow): Candidate {
  return {
    name: row.kind === "label" ? row.title : row.action.label,
    context: null,
  };
}

function createSource(context: MenuContext): Source<CreateRow> {
  const blocked = context.rowContext.agentLaunchBlocks.any !== null;
  return fixedSource({
    heading: "Create",
    rows: createRowsOf(taskOnScreen(context)),
    candidate: createCandidate,
    present: ({ row, nameMarks }) => ({
      id: row.id,
      icon: row.icon,
      name: { text: row.title, marks: nameMarks },
      context: row.context === null ? null : { text: row.context, marks: [] },
      end: blocked
        ? { kind: "note", text: AGENT_MISSING }
        : shortcutEnd(row.shortcut),
      disabled: blocked,
      faded: false,
      run: row.open,
    }),
  });
}

function isListed(action: RowAction, context: RowContext): boolean {
  if (action.id === "mark-unread") {
    return context.shownSessionId !== null;
  }
  return !action.disabled;
}

function actionRowsOf(task: Task | null, context: RowContext): ActionRow[] {
  if (task === null) {
    return [];
  }
  const target: RowTarget = { kind: "task", task };
  return rowActions(target, context)
    .filter((action) => isListed(action, context))
    .map((action) => ({
      kind: "action",
      target,
      action,
      openIn: context.openIn,
    }));
}

function presentAction({
  row,
  nameMarks,
}: Hit<ActionRow | LabelRow>): MenuItem {
  if (row.kind === "label") {
    return {
      id: "action:label",
      icon: Tag,
      name: { text: row.title, marks: nameMarks },
      context: null,
      end: shortcutEnd("label-task"),
      disabled: false,
      faded: false,
      run: ({ fireShortcut }) => fireShortcut("label-task"),
    };
  }
  const { target, action, openIn } = row;
  return {
    id: `action:${action.id}`,
    icon: rowActionIcon(action, openIn),
    name: { text: action.label, marks: nameMarks },
    context: action.detail === null ? null : { text: action.detail, marks: [] },
    end: shortcutEnd(action.shortcut),
    disabled: action.disabled,
    faded: false,
    run: ({ runRowAction }) => {
      const ran = runRowAction(target, action.id);
      return ran.kind === "renamed" ? ran.renamed : Promise.resolve("stayed");
    },
  };
}

function actionsSource(context: MenuContext): Source<ActionRow | LabelRow> {
  const task = taskOnScreen(context);
  const actions = actionRowsOf(task, context.rowContext);
  const labels = task !== null && context.labels ? [LABEL_THIS_TASK] : [];
  return fixedSource({
    heading: task?.title ?? "",
    rows: [...actions.slice(0, -1), ...labels, ...actions.slice(-1)],
    candidate: actionCandidate,
    present: presentAction,
  });
}

function documentCandidate(choice: CopyChoice): Candidate {
  return { name: choice.label, context: null };
}

function presentCopyChoice({ row, nameMarks }: Hit<CopyChoice>): MenuItem {
  const { disabledReason } = row;
  return {
    id: `document:copy-${row.kind}`,
    icon: row.icon,
    name: { text: row.label, marks: nameMarks },
    context:
      disabledReason === null ? null : { text: disabledReason.text, marks: [] },
    end: null,
    disabled: disabledReason !== null,
    faded: false,
    run: async () => {
      if (await row.copy()) {
        row.announce();
      }
      return "stayed";
    },
  };
}

function documentSource({ shownDocument }: MenuContext): Source<CopyChoice> {
  return fixedSource({
    heading: shownDocument?.name ?? "",
    rows: shownDocument?.choices ?? NO_CHOICES,
    candidate: documentCandidate,
    present: presentCopyChoice,
  });
}

function flowEntryCandidate(entry: FlowEntry): Candidate {
  return { name: entry.label, context: null };
}

function flowSource({ flow }: MenuContext): Source<FlowEntry> {
  const flowName = flow?.flowName ?? null;
  return fixedSource({
    heading: flowName === null ? "" : `Flow · /${flowName}`,
    rows: flow?.entries ?? NO_FLOW_ENTRIES,
    candidate: flowEntryCandidate,
    present: ({ row, nameMarks }) => ({
      id: `flow:${row.id}`,
      icon: row.id === "next-step" ? FastForward : Workflow,
      name: { text: row.label, marks: nameMarks },
      context: null,
      end: shortcutEnd(row.shortcut),
      disabled: false,
      faded: false,
      run: () => {
        flow?.run(row.id);
        return Promise.resolve(row.id === "next-step" ? "stayed" : "navigated");
      },
    }),
  });
}
