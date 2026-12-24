import type { FlowConversation } from "@repo/sdk/task";
import { useParams, useSearch } from "@tanstack/react-router";

import { useKnownConversationSession, useTaskList } from "~/api/task.queries";

export const NEW_CONVERSATION = "new";

export function useShownConversationId(): string | null {
  return useSearch({
    strict: false,
    select: ({ conversation }) =>
      conversation === undefined || conversation === NEW_CONVERSATION
        ? null
        : conversation,
  });
}

export function useShownFlowConversation(): FlowConversation | null {
  const shown = useShownConversationId();
  const conversations = useTaskList().data?.flowConversations ?? [];
  return conversations.find(({ task }) => task.id === shown) ?? null;
}

export function useShownSessionId(): string | null {
  const shown = useShownConversationId();
  const talking = useKnownConversationSession(shown);
  const sessionId = useParams({
    strict: false,
    select: (params) => params.sessionId ?? null,
  });
  return sessionId ?? talking;
}
