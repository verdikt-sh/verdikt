import type {
  ConversationCopiesDeletion,
  SentConversationChunk,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import type {
  DeleteConversationCopiesRefusal,
  PutConversationChunkRefusal,
} from "@repo/core/modules/server/domain/server/server-answer.types";

export const CHUNK_REFUSALS: Record<
  PutConversationChunkRefusal,
  () => { value: SentConversationChunk }
> = {
  "hash-mismatch": () => ({ value: "hash-mismatch" }),
  "too-large": () => ({ value: "too-large" }),
  conflict: () => ({ value: "conflict" }),
  "store-full": () => ({ value: "store-full" }),
};

export const DELETION_REFUSALS: Record<
  DeleteConversationCopiesRefusal,
  () => { value: ConversationCopiesDeletion }
> = { unfinished: () => ({ value: "unfinished" }) };
