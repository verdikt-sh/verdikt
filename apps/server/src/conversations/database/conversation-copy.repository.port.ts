import type {
  ChunkClaim,
  CopyHead,
  HeldChunk,
  OtherSideFiles,
  SideOf,
} from "~/conversations/domain/services/chunk/chunk.domain-service";
import type { MeasuredSize, StoredShare } from "~/storage/storage.service";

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

export interface OwnMainCopy {
  organizationId: string;
  owner: string;
  copyId: string;
}

export type MainCopyNames = Pick<
  CopyHead,
  "taskId" | "sessionId" | "conversationId"
>;

export interface OwnSideFilesPage extends OwnMainCopy {
  before: string | null;
  limit: number;
}

export interface OwnSideFile {
  id: string;
  path: string;
  chunks: number;
  rawBytes: number;
  hash: string;
  isComplete: boolean;
}

export interface SealedSideFile {
  fileId: string;
  side: SideOf;
  chunks: number;
  hash: string;
  at: Date;
}

export interface OwnChunk {
  organizationId: string;
  owner: string;
  copyId: string;
  seq: number;
}

export interface CopiesToMark {
  organizationId: string;
  owner: string;
  copyIds: readonly string[];
  movedAt: Date | null;
}

export interface VersionedHead extends CopyHead {
  version: string;
  isFolderErased: boolean;
}

export interface LockedCopy {
  head(): Promise<VersionedHead | null>;
  held(seq: number): Promise<HeldChunk | null>;
  open(copy: NewCopy): Promise<boolean>;
  addChunk(chunk: NewChunk): Promise<void>;
  skipChunk(chunk: NewChunk): Promise<void>;
  renewVersion(): Promise<void>;
  askDeletion(at: Date): Promise<void>;
  isMainHeld(mainId: string): Promise<boolean>;
  wasReplaced(side: SideOf): Promise<boolean>;
  otherSideFiles(side: SideOf): Promise<OtherSideFiles>;
}

export interface ConversationCopyRepositoryPort {
  withCopy<T>(
    copyId: string,
    work: (copy: LockedCopy) => Promise<T>,
  ): Promise<T>;
  listOwn(page: OwnCopiesPage): Promise<OwnCopy[]>;
  namesOfMain(copy: OwnMainCopy): Promise<MainCopyNames | null>;
  sealSideFile(sealed: SealedSideFile): Promise<string[] | null>;
  listOwnSideFiles(page: OwnSideFilesPage): Promise<OwnSideFile[]>;
  ownChunk(chunk: OwnChunk): Promise<{ hash: string | null } | null>;
  figures(filters: ConversationFilters): Promise<ConversationFigures[]>;
  stored(organizationId: string): Promise<MeasuredSize>;
  shares(organizationId: string): Promise<StoredShare[]>;
  markMoved(copies: CopiesToMark): Promise<string[]>;
}
