import type {
  PendingTotal,
  StorageLimit,
} from "~/storage/domain/storage-limit/storage-limit";

export const STORAGE_LIMIT_REPOSITORY = Symbol("STORAGE_LIMIT_REPOSITORY");

export interface ChangedLimit {
  organizationId: string;
  current: StorageLimit;
  maxBytes: number | null;
  pending: PendingTotal | null;
  memberId: string;
  at: Date;
}

export interface StorageLimitRepositoryPort {
  find(organizationId: string): Promise<StorageLimit>;
  save(changed: ChangedLimit): Promise<boolean>;
  applyDue(organizationId: string, at: Date): Promise<boolean>;
}
