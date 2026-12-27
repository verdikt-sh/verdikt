import type { ArchivedList } from "@repo/sdk";
import type {
  ArchivedFlowConversation,
  ArchivedToolConversation,
} from "@repo/sdk/task";

export type ArchivedConversation =
  | ArchivedFlowConversation
  | ArchivedToolConversation;

export function archivedConversationsOf({
  flowConversations,
  toolConversations,
}: ArchivedList): readonly ArchivedConversation[] {
  return [...flowConversations, ...toolConversations].toSorted((one, other) =>
    other.archivedAt.localeCompare(one.archivedAt),
  );
}

export function writtenNameOf(conversation: ArchivedConversation): string {
  return "flowName" in conversation
    ? `/${conversation.flowName}`
    : conversation.toolName;
}
