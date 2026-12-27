import type { Task } from "@repo/sdk";

import { useSessionStatus } from "~/hooks/use-session-statuses";

const NO_SESSION = { id: "", status: "idle", markedUnread: false } as const;

export function useConversationStatus(
  conversation: { task: Task; sessionId: string } | null,
): ReturnType<typeof useSessionStatus> {
  return useSessionStatus(
    conversation?.task.sessions.find(
      ({ id }) => id === conversation.sessionId,
    ) ?? NO_SESSION,
  );
}
