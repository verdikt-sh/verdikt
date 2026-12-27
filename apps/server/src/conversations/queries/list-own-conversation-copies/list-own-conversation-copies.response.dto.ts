interface OwnConversationCopyDto {
  id: string;
  conversationId: string;
  sessionId: string;
  chunks: number;
  rawBytes: number;
  isComplete: boolean;
  updatedAt: Date;
}

export interface ListOwnConversationCopiesResponseDto {
  copies: OwnConversationCopyDto[];
  nextCursor: string | null;
}
