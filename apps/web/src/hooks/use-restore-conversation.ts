import {
  useRestoreConversationTask,
  useRestoreSettled,
  useTaskRestoring,
} from "~/api/task.mutations";
import { notifySaveRefused } from "~/lib/notify";
import { askWake } from "~/lib/session-wake";

export function useRestoreConversation(): (
  id: string,
  show: () => Promise<void>,
) => void {
  const restore = useRestoreConversationTask();
  const settle = useRestoreSettled();
  const isRestoring = useTaskRestoring();
  return (id, show) => {
    if (isRestoring(id)) {
      return;
    }
    restore.mutateAsync({ taskId: id }).then(
      async ({ sessionId }) => {
        if (sessionId !== null) {
          askWake(sessionId);
        }
        await show();
        settle.mutate({ taskId: id });
      },
      (error: unknown) => {
        notifySaveRefused(error);
      },
    );
  };
}
