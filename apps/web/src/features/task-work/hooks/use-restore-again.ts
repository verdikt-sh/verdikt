import type { RestoreRun, Task } from "@repo/sdk";

import { useRestore } from "~/hooks/use-restore";
import { replayedBranch } from "~/lib/missing-worktree";

export function useRestoreAgain(
  { id: taskId, title }: Pick<Task, "id" | "title">,
  restoring: Pick<RestoreRun, "kind"> | null,
): () => void {
  const restore = useRestore();
  return () => {
    const branch = restoring === null ? null : replayedBranch(restoring.kind);
    restore(
      branch === null
        ? { kind: "task", taskId, title }
        : { kind: "worktree", taskId, title, branch },
    );
  };
}
