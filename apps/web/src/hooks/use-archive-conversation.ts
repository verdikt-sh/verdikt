import { useRouter } from "@tanstack/react-router";

import { useArchiveSettled, useArchiveTask } from "~/api/task.mutations";
import {
  notifyFixedFailure,
  notifyRetryable,
  notifyUndoable,
} from "~/lib/notify";

type ConversationToArchive = {
  id: string;
  codes:
    | {
        archived: "FLOW_CONVERSATION.ARCHIVED";
        refused: "FLOW_CONVERSATION.NOT_ARCHIVED";
      }
    | {
        archived: "TOOL_CONVERSATION.ARCHIVED";
        refused: "TOOL_CONVERSATION.NOT_ARCHIVED";
      };
  details: { archived: string; refused: string };
  leave: () => void;
  restore: () => void;
};

export function useArchiveConversation(): (
  conversation: ConversationToArchive,
) => void {
  const router = useRouter();
  const archiveTask = useArchiveTask();
  const archiveSettled = useArchiveSettled();

  const archive = (conversation: ConversationToArchive): void => {
    const { id, codes, details, leave, restore } = conversation;
    const search: object = router.state.location.search;
    if (Reflect.get(search, "conversation") === id) {
      leave();
    }
    const archived = archiveTask.mutateAsync({ taskId: id });
    const dismiss = notifyUndoable(codes.archived, {
      detail: details.archived,
      onUndo: () => {
        archived.then(restore, () => null);
      },
    });
    archived
      .then(
        async () => {
          await archiveSettled.mutateAsync({ taskId: id });
        },
        (error: unknown) => {
          dismiss();
          notifyRetryable(codes.refused, {
            error,
            detail: details.refused,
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
