import type { Task } from "@repo/sdk";

import { useRetryWorktree as useRetry } from "~/api/task.mutations";
import { notifyFailure } from "~/lib/notify";

type WorktreeRetry = { retrying: boolean; onRetry: (() => void) | null };

export function useRetryWorktree(
  task: Pick<Task, "id" | "pickedUp" | "worktree">,
): WorktreeRetry {
  const retry = useRetry();
  return {
    retrying: retry.isPending,
    onRetry:
      task.pickedUp === null && task.worktree.failure !== "never-made"
        ? () => {
            retry.mutate(
              { taskId: task.id },
              {
                onError: (error) => {
                  notifyFailure(error, "WORKTREE.NOT_CREATED");
                },
              },
            );
          }
        : null,
  };
}
