import type { ReadingHost } from "@repo/host/command/command-plan";
import type { CommentThread, Task, TaskList, TaskRun } from "@repo/sdk";
import {
  COMMENTED_TASKS_AT_MOST,
  TASK_RUNS_AT_MOST,
} from "@repo/sdk/task-title";

export function everyTaskOf({
  tasks,
  flowConversations,
  toolConversations,
}: Pick<
  TaskList,
  "tasks" | "flowConversations" | "toolConversations"
>): Task[] {
  return [
    ...tasks,
    ...[...flowConversations, ...toolConversations].map(({ task }) => task),
  ];
}

export async function liveTasks(
  host: Pick<ReadingHost, "task">,
): Promise<Task[]> {
  return everyTaskOf(await host.task.list());
}

async function inPages<Found>(
  taskIds: readonly string[],
  { most, read }: { most: number; read: (ids: string[]) => Promise<Found[]> },
): Promise<Found[]> {
  const pages = Array.from(
    { length: Math.ceil(taskIds.length / most) },
    (_, page) => read(taskIds.slice(page * most, (page + 1) * most)),
  );
  return (await Promise.all(pages)).flat();
}

export function runsOfTasks(
  host: Pick<ReadingHost, "flow">,
  taskIds: readonly string[],
): Promise<TaskRun[]> {
  return inPages(taskIds, {
    most: TASK_RUNS_AT_MOST,
    read: async (ids) => (await host.flow.taskRuns({ taskIds: ids })).runs,
  });
}

export function threadsOfTasks(
  host: Pick<ReadingHost, "comment">,
  taskIds: readonly string[],
): Promise<CommentThread[]> {
  return inPages(taskIds, {
    most: COMMENTED_TASKS_AT_MOST,
    read: async (ids) =>
      (await host.comment.listTaskThreads({ taskIds: ids })).threads,
  });
}
