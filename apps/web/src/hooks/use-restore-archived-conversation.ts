import {
  type RestoredConversation,
  useRestoreFlowConversation,
} from "~/hooks/use-restore-flow-conversation";
import {
  type RestoredToolConversation,
  useRestoreToolConversation,
} from "~/hooks/use-restore-tool-conversation";

export type RestoredArchivedConversation =
  | RestoredConversation
  | RestoredToolConversation;

export function useRestoreArchivedConversation(): (
  conversation: RestoredArchivedConversation,
) => void {
  const restoreFlow = useRestoreFlowConversation();
  const restoreTool = useRestoreToolConversation();
  return (conversation) => {
    if ("flowId" in conversation) {
      restoreFlow(conversation);
    } else {
      restoreTool(conversation);
    }
  };
}
