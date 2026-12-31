import type {
  DeleteConversationCopiesRefusal,
  PutConversationChunkRefusal,
} from "@repo/core/modules/server/domain/server/server-answer.types";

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

export type SentConversationChunk = "stored" | PutConversationChunkRefusal;

export type ConversationCopiesDeletion =
  | "deleted"
  | "not-asked"
  | DeleteConversationCopiesRefusal;
