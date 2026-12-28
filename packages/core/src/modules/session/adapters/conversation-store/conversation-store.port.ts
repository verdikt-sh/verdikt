export const CONVERSATION_STORE_PORT = Symbol("CONVERSATION_STORE_PORT");

export interface ConversationPlace {
  conversationId: string;
  file: string;
}

export interface CarriedFolder {
  from: string;
  to: string;
}

export interface ConversationCopy {
  place: ConversationPlace;
  at: Date;
}

export type KeptConversation = "kept" | "unchanged" | "absent" | "too-large";

export type PutBackConversation = "present" | "put-back" | "no-copy";

export interface ConversationEndRead {
  place: ConversationPlace;
  maxBytes: number;
}

export interface ConversationEnd {
  lines: readonly string[];
  whole: boolean;
}

export interface ConversationDestination extends ConversationPlace {
  folders: readonly CarriedFolder[];
}

export interface ConversationStorePort {
  keep(sessionId: string, copy: ConversationCopy): Promise<KeptConversation>;
  putBack(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<PutBackConversation>;
  carry(from: ConversationPlace, to: ConversationDestination): Promise<void>;
  putBackFrom(from: string, place: ConversationPlace): Promise<void>;
  held(
    places: ReadonlyMap<string, ConversationPlace>,
  ): Promise<ReadonlySet<string>>;
  lastLines(
    sessionId: string,
    read: ConversationEndRead,
  ): Promise<ConversationEnd | null>;
  realPath(path: string): Promise<string | null>;
}
