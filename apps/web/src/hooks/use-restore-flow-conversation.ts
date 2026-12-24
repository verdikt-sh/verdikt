import { useNavigate } from "@tanstack/react-router";

import {
  useRestoreFlowConversationTask,
  useTaskRestoring,
} from "~/api/task.mutations";
import { notifySaveRefused } from "~/lib/notify";

export type RestoredConversation = { id: string; flowId: string };

export function useRestoreFlowConversation(): (
  conversation: RestoredConversation,
) => void {
  const navigate = useNavigate();
  const restore = useRestoreFlowConversationTask();
  const isRestoring = useTaskRestoring();
  return ({ id, flowId }) => {
    if (isRestoring(id)) {
      return;
    }
    restore.mutateAsync({ taskId: id }).then(
      () =>
        navigate({
          to: "/flows/$flowId/edit",
          params: { flowId },
          search: { conversation: id },
        }),
      (error: unknown) => {
        notifySaveRefused(error);
      },
    );
  };
}
