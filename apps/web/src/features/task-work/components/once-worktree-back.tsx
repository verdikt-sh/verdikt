import type { RestoreStep, Task } from "@repo/sdk";
import type { ReactNode } from "react";

import { useRestoreRun } from "~/features/task-work/api/restore.queries";
import { RestoringWork } from "~/features/task-work/components/restoring-work";
import { useRestoreAgain } from "~/features/task-work/hooks/use-restore-again";

const BEFORE_WORKTREE_BACK: ReadonlySet<RestoreStep> = new Set([
  "worktree",
  "documents",
]);

export function OnceWorktreeBack({
  task,
  children,
}: {
  task: Task;
  children: ReactNode;
}) {
  const restoring = useRestoreRun(task.id).data?.run ?? null;
  const tryAgain = useRestoreAgain(task, restoring);
  if (restoring === null || !BEFORE_WORKTREE_BACK.has(restoring.step)) {
    return children;
  }
  return (
    <RestoringWork
      task={task}
      run={restoring}
      onTryAgain={tryAgain}
      launchScreen={children}
    />
  );
}
