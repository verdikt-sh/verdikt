import type { ToolConversation } from "@repo/sdk/task";

import { useTaskList } from "~/api/task.queries";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";

export function useShownToolConversation(): ToolConversation | null {
  const shown = useShownConversationId();
  const conversations = useTaskList().data?.toolConversations ?? [];
  return conversations.find(({ task }) => task.id === shown) ?? null;
}
