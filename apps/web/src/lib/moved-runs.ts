import type { FlowRunChange, TaskRun, TaskRuns } from "@repo/sdk";
import { focusManager, type QueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import {
  isTaskRunsRead,
  readTaskRuns,
  type TaskRunsRead,
  tasksReadBy,
} from "~/lib/host-queries";
import { type Rounds, roundsOf } from "~/lib/rounds";

const CHECK_EVERY_MS = 60_000;
const RUNS_IN_A_PAGE = 100;

type MovedTasks = ReadonlySet<string> | null;

export interface MovedRuns {
  add: (change: FlowRunChange) => void;
  reread: () => Promise<void>;
}

export interface MovedRunRounds extends Rounds, Pick<MovedRuns, "add"> {
  leave: () => void;
}

function withRunsOf(
  held: readonly TaskRun[],
  { taskIds, fresh }: { taskIds: ReadonlySet<string>; fresh: TaskRun[] },
): TaskRun[] {
  const coming = Map.groupBy(fresh, ({ taskId }) => taskId);
  const kept = held.flatMap((run) =>
    taskIds.has(run.taskId) ? (coming.get(run.taskId)?.shift() ?? []) : [run],
  );
  return [...kept, ...[...coming.values()].flat()];
}

function movedAmong(
  taskIds: ReadonlySet<string>,
  listed: readonly string[],
): Set<string> {
  return new Set(listed.filter((id) => taskIds.has(id)));
}

function isCurrent(read: TaskRunsRead): boolean {
  const { fetchStatus, status, isInvalidated } = read.state;
  return (
    read.isActive() &&
    fetchStatus === "idle" &&
    status === "success" &&
    !isInvalidated
  );
}

async function rereadWhole(
  queryClient: QueryClient,
  reads: readonly TaskRunsRead[],
): Promise<void> {
  await Promise.all(
    reads.map(({ queryKey }) =>
      queryClient.invalidateQueries({ queryKey, exact: true }),
    ),
  );
}

async function rereadMoved(
  queryClient: QueryClient,
  { reads, moved }: { reads: TaskRunsRead[]; moved: ReadonlySet<string> },
): Promise<void> {
  const taskIds = movedAmong(moved, reads.flatMap(tasksReadBy));
  if (taskIds.size === 0) {
    return;
  }
  const before = new Map(
    reads.map((read) => [read, read.state.dataUpdateCount]),
  );
  let answer: TaskRuns;
  try {
    answer = await readTaskRuns([...taskIds]);
  } catch {
    await rereadWhole(queryClient, reads);
    return;
  }
  const overtaken = reads.filter((read) => {
    if (!isCurrent(read) || read.state.dataUpdateCount !== before.get(read)) {
      return true;
    }
    const own = movedAmong(taskIds, tasksReadBy(read));
    const fresh = answer.runs.filter(({ taskId }) => own.has(taskId));
    queryClient.setQueryData<TaskRuns>(
      read.queryKey,
      (held) =>
        held && { runs: withRunsOf(held.runs, { taskIds: own, fresh }) },
    );
    return false;
  });
  await rereadIn(queryClient, { reads: overtaken, moved });
}

async function rereadOnceLoaded(
  queryClient: QueryClient,
  { read, moved }: { read: TaskRunsRead; moved: MovedTasks },
): Promise<void> {
  await read.fetch().catch(() => null);
  await rereadIn(queryClient, { reads: [read], moved });
}

async function rereadIn(
  queryClient: QueryClient,
  { reads, moved }: { reads: TaskRunsRead[]; moved: MovedTasks },
): Promise<void> {
  const current = reads.filter(isCurrent);
  const loading = reads.filter(({ state }) => state.fetchStatus === "fetching");
  const doubtful = reads.filter(
    (read) => !current.includes(read) && !loading.includes(read),
  );
  await Promise.all([
    moved === null
      ? rereadWhole(queryClient, current)
      : rereadMoved(queryClient, { reads: current, moved }),
    rereadWhole(queryClient, doubtful),
    ...loading.map((read) => rereadOnceLoaded(queryClient, { read, moved })),
  ]);
}

function readsOf(
  queryClient: QueryClient,
  taskIds: MovedTasks,
): TaskRunsRead[] {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: orpc.flow.taskRuns.key() })
    .filter(isTaskRunsRead)
    .filter(
      (read) =>
        taskIds === null || movedAmong(taskIds, tasksReadBy(read)).size > 0,
    );
}

function pagesToCheck(queryClient: QueryClient): Set<string>[] {
  const reads = readsOf(queryClient, null).filter(isCurrent);
  const runCounts = new Map<string, number>();
  for (const read of reads) {
    const held = Map.groupBy(read.state.data?.runs ?? [], (run) => run.taskId);
    for (const taskId of tasksReadBy(read)) {
      runCounts.set(taskId, held.get(taskId)?.length ?? 0);
    }
  }
  const pages: Set<string>[] = [];
  let left = 0;
  for (const [taskId, count] of runCounts) {
    const cost = Math.max(count, 1);
    if (cost > left) {
      pages.push(new Set());
      left = RUNS_IN_A_PAGE;
    }
    pages.at(-1)?.add(taskId);
    left -= cost;
  }
  return pages;
}

export function movedRuns(queryClient: QueryClient): MovedRuns {
  let named = new Set<string>();
  let everyTask = false;
  let checkedAt = Date.now();

  const rereadNamed = async (): Promise<void> => {
    while (everyTask || named.size > 0) {
      const moved = everyTask ? null : named;
      named = new Set();
      everyTask = false;
      await rereadIn(queryClient, {
        reads: readsOf(queryClient, moved),
        moved,
      });
    }
  };

  return {
    add: ({ taskId }) => {
      if (taskId === null) {
        everyTask = true;
      } else {
        named.add(taskId);
      }
    },
    reread: async () => {
      await rereadNamed();
      if (Date.now() - checkedAt < CHECK_EVERY_MS) {
        return;
      }
      checkedAt = Date.now();
      for (const page of pagesToCheck(queryClient)) {
        await rereadIn(queryClient, {
          reads: readsOf(queryClient, page).filter(isCurrent),
          moved: page,
        });
        await rereadNamed();
      }
    },
  };
}

export function movedRunRounds(
  queryClient: QueryClient,
  signal: AbortSignal,
): MovedRunRounds {
  const { add, reread } = movedRuns(queryClient);
  const rounds = roundsOf(reread, signal);
  const leave = focusManager.subscribe((focused) => {
    if (focused) {
      rounds.ask();
    }
  });
  return { ...rounds, add, leave };
}
