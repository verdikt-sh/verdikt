import type {
  Automation,
  AutomationPause,
  Occurrence,
  Task,
  TaskRun,
  TriggerStop,
} from "@repo/sdk";

import {
  type AutomationRowKey,
  automationRowKey,
  type MoreRunsRowKey,
  moreRunsRowKey,
  type OccurrenceRowKey,
  occurrenceRowKey,
  type TaskRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  NO_ATTENTION,
  runsAttention,
} from "~/features/sidebar/lib/run-attention";
import type { TasksWaiting, TreeRow } from "~/features/sidebar/lib/tree-rows";
import { isSaved } from "~/lib/automation-cache";
import { sidebarAutomationsOf } from "~/lib/automation-runs";
import { shownPauseOf, stopOf } from "~/lib/automation-state";
import { occurrenceMark } from "~/lib/occurrence-words";
import type { SidebarGroupKey } from "~/lib/sidebar-sections";

type RunsMark = "asks" | "failed" | "working";

export type AutomationsMark = RunsMark | "paused" | "stopped";

export type AutomationTreeRow =
  | {
      kind: "automation";
      key: AutomationRowKey;
      automation: Automation;
      saved: boolean;
      pause: AutomationPause | null;
      stop: TriggerStop | null;
      mark: RunsMark | null;
      waits: TasksWaiting | null;
      expanded: boolean | null;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "occurrence";
      key: OccurrenceRowKey | TaskRowKey;
      parent: AutomationRowKey;
      occurrence: Occurrence;
      task: Task | null;
      waits: TasksWaiting | null;
      off: boolean;
      setSize: number;
      posInSet: number;
    }
  | {
      kind: "more-runs";
      key: MoreRunsRowKey;
      parent: AutomationRowKey;
      automationId: string;
      count: number;
      setSize: number;
      posInSet: number;
    };

type AutomationsShown = {
  tasks: ReadonlyMap<string, Task>;
  taskRuns: readonly TaskRun[];
  folded: ReadonlySet<string>;
  isOff: (task: Task) => boolean;
};

export const RUNS_MARK_STATUS = {
  asks: "needs-input",
  failed: "failed",
  working: "working",
} as const satisfies Record<RunsMark, string>;

const RUNS_SHOWN = 5;

const AUTOMATIONS_KEY: SidebarGroupKey = "label:automations";

const RUNS_URGENCY = ["asks", "failed", "working"] as const;

const URGENCY = ["asks", "paused", "stopped", "failed", "working"] as const;

const TASK_OF_KEY =
  /^(?:task|run|session|step|variants|variant|phase|new-session):([^/]+)/u;

function mostUrgentRun(runs: readonly Occurrence[]): RunsMark | null {
  const marks = new Set<string>(runs.map(occurrenceMark));
  return RUNS_URGENCY.find((mark) => marks.has(mark)) ?? null;
}

function tasksWaiting(
  runs: readonly Occurrence[],
  { tasks, taskRuns }: Pick<AutomationsShown, "tasks" | "taskRuns">,
): TasksWaiting | null {
  const waiting = runs.flatMap((run) => {
    const task = run.task === null ? undefined : tasks.get(run.task.id);
    if (task === undefined) return [];
    const mark = occurrenceMark(run);
    const told = mark === "asks" || mark === "failed";
    return [{ id: task.id, sessions: told ? [] : task.sessions }];
  });
  if (waiting.length === 0) return null;
  const taskIds = waiting.map(({ id }) => id);
  const ids = new Set(taskIds);
  const { past } = runsAttention(
    taskRuns.filter(({ taskId }) => ids.has(taskId)),
  );
  return {
    taskIds,
    attention: {
      ...NO_ATTENTION,
      past,
      sessions: waiting.flatMap(({ sessions }) => sessions),
    },
    worktreeFailed: false,
  };
}

function pauseOf(automation: Automation): AutomationPause | null {
  return automation.enabled ? shownPauseOf(automation) : null;
}

function mostUrgent(
  automations: readonly Automation[],
): AutomationsMark | null {
  const marks = new Set<AutomationsMark | null>(
    automations.flatMap((automation) => [
      mostUrgentRun(automation.runs),
      pauseOf(automation) === null ? null : ("paused" as const),
      stopOf(automation) === null ? null : ("stopped" as const),
    ]),
  );
  return URGENCY.find((mark) => marks.has(mark)) ?? null;
}

function rowsOf(
  automation: Automation,
  {
    tasks,
    taskRuns,
    folded,
    isOff,
    ...position
  }: AutomationsShown & { setSize: number; posInSet: number },
): TreeRow[] {
  const key = automationRowKey(automation.id);
  const nested = automation.runs.filter(
    ({ task }) => task === null || tasks.has(task.id),
  );
  const expanded = nested.length === 0 ? null : !folded.has(key);
  const shown = expanded === true ? nested.slice(0, RUNS_SHOWN) : [];
  const inRows = new Set(shown);
  const hidden = automation.runs.filter((run) => !inRows.has(run));
  const row: TreeRow = {
    kind: "automation",
    key,
    automation,
    saved: isSaved(automation),
    pause: pauseOf(automation),
    stop: stopOf(automation),
    mark: mostUrgentRun(hidden),
    waits: tasksWaiting(hidden, { tasks, taskRuns }),
    expanded,
    ...position,
  };
  const left = nested.length - shown.length;
  if (expanded !== true) {
    return [row];
  }
  const setSize = shown.length + (left > 0 ? 1 : 0);
  return [
    row,
    ...shown.map((occurrence, index): TreeRow => {
      const task =
        occurrence.task === null
          ? null
          : (tasks.get(occurrence.task.id) ?? null);
      return {
        kind: "occurrence",
        key: occurrenceRowKey(occurrence),
        parent: key,
        occurrence,
        task,
        waits: tasksWaiting([occurrence], { tasks, taskRuns }),
        off: task !== null && isOff(task),
        setSize,
        posInSet: index + 1,
      };
    }),
    ...(left > 0
      ? [
          {
            kind: "more-runs",
            key: moreRunsRowKey(automation.id),
            parent: key,
            automationId: automation.id,
            count: left,
            setSize,
            posInSet: setSize,
          } satisfies TreeRow,
        ]
      : []),
  ];
}

export function automationRows(
  automations: readonly Automation[],
  { first, ...shown }: AutomationsShown & { first: boolean },
): TreeRow[] {
  const listed = sidebarAutomationsOf(automations);
  if (listed.length === 0) {
    return [];
  }
  const expanded = !shown.folded.has(AUTOMATIONS_KEY);
  return [
    {
      kind: "group",
      key: AUTOMATIONS_KEY,
      text: "Automations",
      count: listed.length,
      expanded,
      first,
      waits: expanded
        ? null
        : tasksWaiting(
            listed.flatMap(({ runs }) => runs),
            shown,
          ),
      mark: expanded ? null : mostUrgent(listed),
    },
    ...(expanded
      ? listed.flatMap((automation, index) =>
          rowsOf(automation, {
            ...shown,
            setSize: listed.length,
            posInSet: index + 1,
          }),
        )
      : []),
  ];
}

export function rowShowing(
  rows: readonly TreeRow[],
  {
    key,
    automations,
    runs,
    tasks,
  }: {
    key: string | null;
    automations: readonly Automation[];
    runs: ReadonlySet<string>;
    tasks: ReadonlySet<string>;
  },
): string | null {
  if (key === null) {
    return null;
  }
  const taskId = TASK_OF_KEY.exec(key)?.[1] ?? null;
  const isRun = taskId !== null && runs.has(taskId);
  const shown = isRun ? taskRowKey(taskId) : key;
  if (rows.some((row) => row.key === shown)) {
    return shown;
  }
  const owner = automations.find(
    ({ id, runs: own }) =>
      automationRowKey(id) === shown ||
      (taskId !== null
        ? isRun && own.some(({ task }) => task?.id === taskId)
        : own.some((run) => occurrenceRowKey(run) === shown)),
  );
  const holders: string[] =
    owner !== undefined
      ? [automationRowKey(owner.id), AUTOMATIONS_KEY]
      : taskId !== null && tasks.has(taskId)
        ? ["label:tasks"]
        : [];
  return (
    holders.find((holder) =>
      rows.some(
        (row) => row.key === holder && (row.kind !== "group" || !row.expanded),
      ),
    ) ?? shown
  );
}
