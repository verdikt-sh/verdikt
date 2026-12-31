import type {
  RowDeletion,
  RowPrune,
  StoredSize,
} from "~/storage/storage.service";

export const SYNC_PRUNE_REPOSITORY = Symbol("SYNC_PRUNE_REPOSITORY");

export interface OrganizationPrune extends RowPrune {
  organizationId: string;
}

export interface OrganizationDeletion extends RowDeletion {
  organizationId: string;
}

export interface StoredContent {
  organizationId: string;
  hash: string;
}

export interface SyncPruneRepositoryPort {
  sizeOfLeavingDocuments(prune: OrganizationPrune): Promise<StoredSize>;
  sizeOfLeavingComments(prune: OrganizationPrune): Promise<StoredSize>;
  pruneDocuments(prune: OrganizationDeletion): Promise<void>;
  pruneComments(prune: OrganizationDeletion): Promise<void>;
  listUnusedHashes(organizationId: string): Promise<string[]>;
  whileUnused(
    content: StoredContent,
    erase: () => Promise<void>,
  ): Promise<void>;
}
