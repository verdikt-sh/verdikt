import type { Task } from "@repo/sdk";
import { type Query, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import {
  isPresenceRead,
  missingWorktreeTaskIds,
  PRESENCE_REREAD_MS,
  worktreePresenceQuery,
} from "~/lib/host-queries";
import { isMissing, type MissingPresence } from "~/lib/missing-worktree";

const TASK_ID_SEPARATOR = " ";

export function useWorktreePresence(taskId: string, enabled: boolean) {
  return useQuery({ ...worktreePresenceQuery(taskId), enabled });
}

export function useMissingWorktree(
  task: Pick<Task, "id" | "worktree"> | null,
): MissingPresence | null {
  const presence = useQuery({
    ...worktreePresenceQuery(task?.id ?? ""),
    enabled: task?.worktree.status === "ready",
    staleTime: PRESENCE_REREAD_MS,
  }).data;
  return isMissing(presence) ? presence : null;
}

export function useMissingWorktrees(): ReadonlySet<string> {
  const queryClient = useQueryClient();
  const missingTaskIdList = useSyncExternalStore(
    (changed) =>
      queryClient.getQueryCache().subscribe((event: { query: Query }) => {
        if (isPresenceRead(event.query)) {
          changed();
        }
      }),
    () =>
      missingWorktreeTaskIds(queryClient).toSorted().join(TASK_ID_SEPARATOR),
  );
  return new Set(
    missingTaskIdList === "" ? [] : missingTaskIdList.split(TASK_ID_SEPARATOR),
  );
}
