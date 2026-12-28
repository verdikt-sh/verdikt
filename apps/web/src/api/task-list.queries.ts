import type { Session, Task } from "@repo/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { taskListQuery } from "~/lib/host-queries";
import { inSpace, type Space } from "~/lib/in-space";

const NO_SESSIONS: readonly Session[] = [];
const NO_TASKS: readonly Task[] = [];

export function useReadTaskList() {
  const queryClient = useQueryClient();
  return () => queryClient.query({ ...taskListQuery(), staleTime: "static" });
}

export function useCachedTasksIn(space: Space): readonly Task[] {
  const { data } = useQuery({
    ...taskListQuery(),
    staleTime: "static",
    select: ({ tasks }) => tasks.filter((task) => inSpace(task, space)),
  });
  return data ?? NO_TASKS;
}

export function useCachedWorktreePath(taskId: string | null): string | null {
  const { data } = useQuery({
    ...taskListQuery(),
    enabled: false,
    select: ({ tasks }) => {
      const worktree = tasks.find(({ id }) => id === taskId)?.worktree;
      return worktree?.status === "ready" ? worktree.path : null;
    },
  });
  return taskId === null ? null : (data ?? null);
}

export function useCachedTaskSessions(taskId: string): readonly Session[] {
  const { data } = useQuery({
    ...taskListQuery(),
    enabled: false,
    select: ({ tasks }) => tasks.find(({ id }) => id === taskId)?.sessions,
  });
  return data ?? NO_SESSIONS;
}

export function useCachedIsMyTask(taskId: string | null): boolean {
  const { data } = useQuery({
    ...taskListQuery(),
    enabled: false,
    select: ({ tasks }) => tasks.some(({ id }) => id === taskId),
  });
  return data !== false;
}
