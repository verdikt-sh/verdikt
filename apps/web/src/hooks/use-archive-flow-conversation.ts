import type { FlowConversation } from "@repo/sdk/task";
import { taskTitleOf } from "@repo/sdk/task-title";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { useArchiveSettled, useArchiveTask } from "~/api/task.mutations";
import { useRestoreFlowConversation } from "~/hooks/use-restore-flow-conversation";
import { messageOf } from "~/lib/messages";
import {
  notifyFixedFailure,
  notifyRetryable,
  notifyUndoable,
} from "~/lib/notify";

export function useArchiveFlowConversation(): (
  conversation: FlowConversation,
) => void {
  const router = useRouter();
  const navigate = useNavigate();
  const archiveTask = useArchiveTask();
  const archiveSettled = useArchiveSettled();
  const restore = useRestoreFlowConversation();

  const leaveIfShown = (id: string, flowId: string): void => {
    const search: object = router.state.location.search;
    if (Reflect.get(search, "conversation") === id) {
      void navigate({
        to: "/flows/$flowId",
        params: { flowId },
        replace: true,
      });
    }
  };

  const archive = (conversation: FlowConversation): void => {
    const { task, flowId, flowName, request } = conversation;
    const values = { flow: `/${flowName}`, request: taskTitleOf(request) };
    leaveIfShown(task.id, flowId);
    const archived = archiveTask.mutateAsync({ taskId: task.id });
    const dismiss = notifyUndoable("FLOW_CONVERSATION.ARCHIVED", {
      detail: messageOf("FLOW_CONVERSATION.ARCHIVED", values).detail,
      onUndo: () => {
        archived.then(
          () => {
            restore({ id: task.id, flowId });
          },
          () => null,
        );
      },
    });
    archived
      .then(
        async () => {
          await archiveSettled.mutateAsync({ taskId: task.id });
        },
        (error: unknown) => {
          dismiss();
          notifyRetryable("FLOW_CONVERSATION.NOT_ARCHIVED", {
            error,
            detail: messageOf("FLOW_CONVERSATION.NOT_ARCHIVED", values).detail,
            onRetry: () => {
              archive(conversation);
            },
          });
        },
      )
      .catch((error: unknown) => {
        notifyFixedFailure(error, "UNEXPECTED");
      });
  };
  return archive;
}
