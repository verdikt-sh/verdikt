import type { TrimmedChunk } from "~/conversations/domain/conversation-copy/trimmed-chunk";
import type { RowPrune, StoredSize } from "~/storage/storage.service";

export const CONVERSATION_PRUNING_REPOSITORY = Symbol(
  "CONVERSATION_PRUNING_REPOSITORY",
);

export interface ConversationPrune extends RowPrune {
  organizationId: string;
  newestCopyId: string | null;
}

export interface CopyTrim {
  copyId: string;
  prune: ConversationPrune;
  budget: number | null;
}

export interface TaskCopies {
  organizationId: string;
  owner: string;
  taskId: string;
}

export interface ConversationPruningRepositoryPort {
  countBytes(organizationId: string): Promise<number>;
  listOldest(prune: ConversationPrune): Promise<string[]>;
  findLeaving(prune: ConversationPrune): Promise<StoredSize>;
  trim(trim: CopyTrim): Promise<TrimmedChunk[]>;
  listEmptied(organizationId: string): Promise<string[]>;
  whileEmpty(copyId: string, work: () => Promise<void>): Promise<void>;
  emptyCopiesOfTask(copies: TaskCopies, at: Date): Promise<string[]>;
  listBeingDeleted(organizationId: string): Promise<string[]>;
  deleteCopy(copyId: string, eraseBlobs: () => Promise<void>): Promise<void>;
}
