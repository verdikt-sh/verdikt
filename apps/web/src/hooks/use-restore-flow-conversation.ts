import { useNavigate } from "@tanstack/react-router";

import {
  useRestoreFlowConversationTask,
  useRestoreSettled,
  useTaskRestoring,
} from "~/api/task.mutations";
import { notifySaveRefused } from "~/lib/notify";
import { askWake } from "~/lib/session-wake";

export type RestoredConversation = { id: string; flowId: string };

export function useRestoreFlowConversation(): (
  conversation: RestoredConversation,
) => void {
  const navigate = useNavigate();
  const restore = useRestoreFlowConversationTask();
  const settle = useRestoreSettled();
  const isRestoring = useTaskRestoring();
  return ({ id, flowId }) => {
    if (isRestoring(id)) {
      return;
    }
    restore.mutateAsync({ taskId: id }).then(
      async ({ sessionId }) => {
        if (sessionId !== null) {
          askWake(sessionId);
        }
        await navigate({
          to: "/flows/$flowId/edit",
          params: { flowId },
          search: { conversation: id },
        });
        settle.mutate({ taskId: id });
      },
      (error: unknown) => {
        notifySaveRefused(error);
      },
    );
  };
}
