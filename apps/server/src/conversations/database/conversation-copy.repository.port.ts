import type {
  ChunkClaim,
  CopyHead,
  HeldChunk,
} from "~/conversations/domain/services/chunk/chunk.domain-service";
import type { StoredSize } from "~/storage/storage.service";

export const CONVERSATION_COPY_REPOSITORY = Symbol(
  "CONVERSATION_COPY_REPOSITORY",
);

export interface NewChunk extends ChunkClaim {
  storedSize: number;
  at: Date;
}

export type NewCopy = Omit<ChunkClaim, "seq" | "start" | "rawSize" | "hash"> & {
  at: Date;
};

export interface ConversationFilters {
  organizationId: string;
  since: Date;
  until: Date | null;
  memberId: string | null;
}

export interface ConversationFigures {
  memberId: string;
  taskId: string;
  conversations: number;
  storedBytes: number;
}

export interface OwnCopiesPage {
  organizationId: string;
  owner: string;
  sessionIds: readonly string[];
  before: string | null;
  limit: number;
}

export interface OwnCopy {
  id: string;
  conversationId: string;
  sessionId: string;
  chunks: number;
  rawBytes: number;
  isComplete: boolean;
  updatedAt: Date;
}

export interface OwnChunk {
  organizationId: string;
  owner: string;
  copyId: string;
  seq: number;
}

export interface VersionedHead extends CopyHead {
  version: string;
}

export interface LockedCopy {
  head(): Promise<VersionedHead | null>;
  held(seq: number): Promise<HeldChunk | null>;
  open(copy: NewCopy): Promise<boolean>;
  addChunk(chunk: NewChunk): Promise<void>;
  skipChunk(chunk: NewChunk): Promise<void>;
  renewVersion(): Promise<void>;
  askDeletion(at: Date): Promise<void>;
  close(): Promise<void>;
}

export interface ConversationCopyRepositoryPort {
  withCopy<T>(
    copyId: string,
    work: (copy: LockedCopy) => Promise<T>,
  ): Promise<T>;
  listOwn(page: OwnCopiesPage): Promise<OwnCopy[]>;
  ownChunk(chunk: OwnChunk): Promise<{ hash: string | null } | null>;
  figures(filters: ConversationFilters): Promise<ConversationFigures[]>;
  stored(organizationId: string): Promise<StoredSize>;
}
