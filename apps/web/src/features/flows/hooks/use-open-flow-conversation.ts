import type { ChangeFlowInput, FlowConversationTask } from "@repo/sdk/task";
import { useNavigate } from "@tanstack/react-router";

import { useOpenConversation } from "~/hooks/use-open-conversation";

type ConversationIds = Pick<ChangeFlowInput, "id" | "session">;

type FlowConversationOpening = Omit<
  ReturnType<typeof useOpenConversation>,
  "open"
> & {
  open: (
    ask: (ids: ConversationIds) => Promise<FlowConversationTask>,
  ) => Promise<void>;
};

export function useOpenFlowConversation(): FlowConversationOpening {
  const navigate = useNavigate();
  const { open, ...opening } = useOpenConversation();
  return {
    ...opening,
    open: (ask) =>
      open(async (ids) => {
        const { flowId } = await ask(ids);
        await navigate({
          to: "/flows/$flowId/edit",
          params: { flowId },
          search: { conversation: ids.id },
        });
      }),
  };
}
