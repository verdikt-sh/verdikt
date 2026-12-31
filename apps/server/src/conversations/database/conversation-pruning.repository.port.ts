import type { TrimmedChunk } from "~/conversations/domain/conversation-copy/trimmed-chunk";
import type {
  MeasuredSize,
  PruneGrant,
  RowPrune,
} from "~/storage/storage.service";

export const CONVERSATION_PRUNING_REPOSITORY = Symbol(
  "CONVERSATION_PRUNING_REPOSITORY",
);

export interface ConversationPrune extends RowPrune {
  organizationId: string;
  newestCopyId: string | null;
}

export interface LeavingCopy {
  copyId: string;
  dated: string;
  newerBytes: string;
  throughSeq: number | null;
}

export interface CopiesTrim {
  copies: readonly LeavingCopy[];
  prune: ConversationPrune;
  budget: number | null;
}

export interface TrimmedCopy {
  copyId: string;
  chunks: TrimmedChunk[];
  isEmptied: boolean;
}

export interface UnfinishedFiles {
  organizationId: string;
  idleSince: Date;
  at: Date;
  grant: PruneGrant | null;
}

export interface FolderErasure {
  copyId: string;
  at: Date;
  erase: () => Promise<void>;
}

export interface TaskCopies {
  organizationId: string;
  owner: string;
  taskId: string;
}

export interface ConversationPruningRepositoryPort {
  countBytes(organizationId: string): Promise<number>;
  listLeaving(prune: ConversationPrune): Promise<LeavingCopy[]>;
  findLeaving(prune: ConversationPrune): Promise<MeasuredSize>;
  trim(trim: CopiesTrim): Promise<TrimmedCopy[]>;
  listEmptied(organizationId: string): Promise<string[]>;
  eraseEmptied(erasure: FolderErasure): Promise<boolean>;
  askDeletionOfUnfinished(unfinished: UnfinishedFiles): Promise<void>;
  emptyCopiesOfTask(copies: TaskCopies, at: Date): Promise<string[]>;
  listBeingDeleted(organizationId: string): Promise<string[]>;
  deleteCopy(copyId: string, eraseBlobs: () => Promise<void>): Promise<void>;
}
