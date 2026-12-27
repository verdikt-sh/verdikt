import type { FlowConversation } from "@repo/sdk/task";
import { taskTitleOf } from "@repo/sdk/task-title";
import { useNavigate } from "@tanstack/react-router";

import { useArchiveConversation } from "~/hooks/use-archive-conversation";
import { useRestoreFlowConversation } from "~/hooks/use-restore-flow-conversation";
import { messageOf } from "~/lib/messages";

export function useArchiveFlowConversation(): (
  conversation: FlowConversation,
) => void {
  const navigate = useNavigate();
  const archive = useArchiveConversation();
  const restore = useRestoreFlowConversation();
  return ({ task: { id }, flowId, flowName, request }) => {
    const values = { flow: `/${flowName}`, request: taskTitleOf(request) };
    archive({
      id,
      codes: {
        archived: "FLOW_CONVERSATION.ARCHIVED",
        refused: "FLOW_CONVERSATION.NOT_ARCHIVED",
      },
      details: {
        archived: messageOf("FLOW_CONVERSATION.ARCHIVED", values).detail,
        refused: messageOf("FLOW_CONVERSATION.NOT_ARCHIVED", values).detail,
      },
      leave: () => {
        void navigate({
          to: "/flows/$flowId",
          params: { flowId },
          replace: true,
        });
      },
      restore: () => {
        restore({ id, flowId });
      },
    });
  };
}
