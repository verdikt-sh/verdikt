export interface ConversationMessageResponseDto {
  from: "user" | "assistant";
  text: string;
}

export interface ReadArchivedConversationResponseDto {
  messages: ConversationMessageResponseDto[];
  whole: boolean;
}
