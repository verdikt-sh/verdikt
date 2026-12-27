import type { TaskList, Uncommitted } from "@repo/sdk";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { orpc } from "~/lib/host";
import {
  moveToPersonalFactsQuery,
  taskListQuery,
  uncommittedQuery,
} from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";

const REREAD_MS = 1000;
const NO_WORKTREE: Uncommitted = { kind: "none" };
const NOT_LISTED: Uncommitted = { kind: "unknown" };

function hasCreatingWorktree(list: TaskList | undefined): boolean {
  return (
    list?.tasks.some((task) => task.worktree.status === "creating") ?? false
  );
}

export function useTaskList() {
  const created = useIsMutating({
    mutationKey: orpc.task.create.mutationKey(),
  });
  const pickedUp = useIsMutating({
    mutationKey: orpc.team.pickUp.mutationKey(),
  });
  return useQuery({
    ...taskListQuery(),
    refetchOnMount: false,
    refetchInterval: (query) =>
      created + pickedUp === 0 && hasCreatingWorktree(query.state.data)
        ? REREAD_MS
        : false,
  });
}

export function useTaskListRereadWhile(waiting: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const reread = (): void => {
      void queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    };
    reread();
    const timer = setInterval(reread, REREAD_MS);
    return () => {
      clearInterval(timer);
    };
  }, [waiting, queryClient]);
}

export function useMembersCommented(taskId: string | null): boolean | null {
  const { data, failureCount } = useQuery(moveToPersonalFactsQuery(taskId));
  if (data === undefined) {
    return failureCount === 0 ? false : null;
  }
  return data.membersCommented;
}

export function useUncommitted(
  taskId: string,
  ready: boolean,
): Uncommitted | undefined {
  const query = useQuery({
    ...uncommittedQuery(taskId),
    enabled: ready,
    select: ({ uncommitted }) => uncommitted,
  });
  if (!ready) {
    return NO_WORKTREE;
  }
  return query.isError ? NOT_LISTED : query.data;
}

export function useHasTeardown(taskId: string, ready: boolean): boolean {
  const query = useQuery({
    ...uncommittedQuery(taskId),
    enabled: ready,
    select: ({ teardown }) => teardown,
  });
  return ready && (query.data ?? false);
}

export function useIsPickedUpTask(taskId: string | null): boolean | null {
  return (
    useQuery({
      ...taskListQuery(),
      refetchOnMount: false,
      select: (list) =>
        list.tasks.some((task) => task.id === taskId && task.pickedUp !== null),
    }).data ?? null
  );
}

export function useSpaceOfTask(taskId: string | null): Space | undefined {
  return useQuery({
    ...taskListQuery(),
    refetchOnMount: false,
    select: (list) => list.tasks.find((task) => task.id === taskId)?.orgId,
  }).data;
}

export function useKnownConversationSession(
  taskId: string | null,
): string | null {
  const { data } = useQuery({
    ...taskListQuery(),
    enabled: false,
    select: (list) =>
      [...list.flowConversations, ...list.toolConversations].find(
        ({ task }) => task.id === taskId,
      )?.sessionId,
  });
  return data ?? null;
}
