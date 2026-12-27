import { useUnreadCommentsByTask } from "~/api/comment.queries";
import {
  type RowAttention,
  useRowAttention,
} from "~/features/sidebar/components/attention-marks";
import type { TasksWaiting } from "~/features/sidebar/lib/tree-rows";

export function useTasksAttention(waits: TasksWaiting | null): RowAttention {
  const unread = useUnreadCommentsByTask();
  const taskIds = waits?.taskIds ?? [];
  return useRowAttention(waits?.attention ?? null, {
    comments: taskIds.reduce((sum, id) => sum + (unread.get(id) ?? 0), 0),
    worktreeFailed: waits?.worktreeFailed ?? false,
  });
}
