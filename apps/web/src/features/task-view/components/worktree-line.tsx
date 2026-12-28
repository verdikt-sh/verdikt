import type { Task } from "@repo/sdk";

import { WorktreeFailed } from "~/components/worktree-failed";
import { TaskLine } from "~/features/task-view/components/task-line";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { MESSAGES } from "~/lib/messages";

export function WorktreeLine({ task }: { task: Task }) {
  const { worktree } = task;
  const retry = useRetryWorktree(task);
  if (worktree.status === "creating" && worktree.kind === "worktree") {
    return <TaskLine>{MESSAGES["WORKTREE.CREATING"].text}</TaskLine>;
  }
  if (worktree.status === "failed") {
    return (
      <TaskLine>
        <WorktreeFailed failure={worktree.failure} {...retry} />
      </TaskLine>
    );
  }
  return null;
}
