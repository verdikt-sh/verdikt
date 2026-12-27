import type { NoServerCopy } from "@repo/core/modules/conversation-download/conversation-download.service";

export interface ServerConversationResponseDto {
  sessionId: string;
  state: NoServerCopy | "available";
}

export interface ListServerConversationsResponseDto {
  orgId: string | null;
  conversations: ServerConversationResponseDto[];
}
