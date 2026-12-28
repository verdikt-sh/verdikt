import type { DocumentKind } from "@repo/core/libs/document-kind/document-kind";
export type {
  CommonRefusal,
  ServerAnswer,
} from "@repo/core/modules/server/domain/server/server.types";

export type SignInRefusal = "credentials" | "email-invalid" | "bad-request";

export type SignOutDeviceRefusal = "device-gone";

export type { DocumentKind };

export type PutDocumentRefusal =
  | "hash-mismatch"
  | "not-text"
  | "kind-not-kept"
  | "too-large";

export type SentDocument = "stored" | PutDocumentRefusal;

export type DocumentContent = { kind: DocumentKind; bytes: Uint8Array };

export type ReadDocumentRefusal = "document-gone";

export type PutConversationChunkRefusal =
  | "hash-mismatch"
  | "too-large"
  | "conflict"
  | "store-full";

export type SentConversationChunk = "stored" | PutConversationChunkRefusal;

export type DeleteConversationCopiesRefusal = "unfinished";

export type ConversationCopiesDeletion =
  | "deleted"
  | "not-asked"
  | DeleteConversationCopiesRefusal;

export type ServerConversationCopy = {
  id: string;
  conversationId: string;
  sessionId: string;
  chunks: number;
  bytes: number;
  complete: boolean;
  updatedAt: string;
};

export type ConversationCopiesPage = {
  copies: readonly ServerConversationCopy[];
  nextCursor: string | null;
};

export type ConversationChunkContent = { hash: string; gzip: Uint8Array };

export type ReadConversationChunkRefusal = "copy-gone" | "chunk-gone";

export type ReadConversationChunk =
  | ConversationChunkContent
  | ReadConversationChunkRefusal;

export type AppendedSkillUses = { stored: number; unfit: readonly string[] };

export type AppendSkillUsesRefusal = "invalid";

export type FrictionUpload = {
  id: string;
  reportedAt: string;
  sentence: string;
  taskId: string;
  sessionId: string;
  repo: { name: string; remote: string | null };
  model: string | null;
  claudeCodeVersion: string | null;
  agent: string;
  agentVersion: string | null;
};

export type FrictionsStored = { stored: number };

export type PutFrictionsRefusal = "invalid";

export type SentFrictions = FrictionsStored | PutFrictionsRefusal;

export type ForbiddenRefusal = "forbidden";

export type SetStoragePolicyRefusal =
  | ForbiddenRefusal
  | "confirmation-needed"
  | "policy-changed";
