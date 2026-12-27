import { useNavigate } from "@tanstack/react-router";

import { useRestoreConversation } from "~/hooks/use-restore-conversation";

export type RestoredConversation = { id: string; flowId: string };

export function useRestoreFlowConversation(): (
  conversation: RestoredConversation,
) => void {
  const navigate = useNavigate();
  const restore = useRestoreConversation();
  return ({ id, flowId }) => {
    restore(id, () =>
      navigate({
        to: "/flows/$flowId/edit",
        params: { flowId },
        search: { conversation: id },
      }),
    );
  };
}
