export type ConversationUploadState =
  | "following"
  | "refused"
  | "too-large"
  | "missing";

export type ConversationUploadRefusal =
  | "hash-mismatch"
  | "conflict"
  | "secrets-lost";

export interface ConversationUploadOwner {
  orgId: string;
  owner: string;
}

export interface KeptConversation {
  conversationId: string;
  sessionId: string;
  taskId: string;
  file: string;
}

export interface ConversationTail {
  start: number;
  hash: string;
}
