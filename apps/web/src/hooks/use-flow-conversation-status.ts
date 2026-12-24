import type { FlowConversation } from "@repo/sdk/task";

import { useSessionStatus } from "~/hooks/use-session-statuses";

const NO_SESSION = { id: "", status: "idle", markedUnread: false } as const;

export function useFlowConversationStatus(
  conversation: FlowConversation | null,
): ReturnType<typeof useSessionStatus> {
  return useSessionStatus(
    conversation?.task.sessions.find(
      ({ id }) => id === conversation.sessionId,
    ) ?? NO_SESSION,
  );
}
