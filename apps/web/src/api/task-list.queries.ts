import type { Session } from "@repo/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { taskListQuery } from "~/lib/host-queries";

const NO_SESSIONS: readonly Session[] = [];

export function useReadTaskList() {
  const queryClient = useQueryClient();
  return () => queryClient.query({ ...taskListQuery(), staleTime: "static" });
}

export function useCachedTaskList() {
  return useQuery({ ...taskListQuery(), staleTime: "static" });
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
