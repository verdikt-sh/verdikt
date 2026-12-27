export const CONVERSATION_STORE_PORT = Symbol("CONVERSATION_STORE_PORT");

export interface ConversationPlace {
  conversationId: string;
  file: string;
}

export interface ConversationCopy {
  place: ConversationPlace;
  at: Date;
}

export type KeptConversation = "kept" | "unchanged" | "absent" | "too-large";

export type PutBackConversation = "present" | "put-back" | "no-copy";

export interface ConversationStorePort {
  keep(sessionId: string, copy: ConversationCopy): Promise<KeptConversation>;
  putBack(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<PutBackConversation>;
  carry(from: ConversationPlace, to: ConversationPlace): Promise<void>;
  realPath(path: string): Promise<string | null>;
}
