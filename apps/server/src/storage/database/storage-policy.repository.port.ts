import type {
  PendingLimits,
  StorageLimits,
  StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { StoredKindName, StoredSize } from "~/storage/domain/stored-kind";

export const STORAGE_POLICY_REPOSITORY = Symbol("STORAGE_POLICY_REPOSITORY");

export interface SeededPolicies {
  organizationId: string;
  policies: readonly StoragePolicy[];
  at: Date;
}

export interface UndonePolicy {
  organizationId: string;
  kind: StoredKindName;
  revision: number | null;
}

export interface PolicyVersion {
  organizationId: string;
  kind: StoredKindName;
  revision: number;
}

export interface ChangedPolicy extends PolicyVersion {
  limits: StorageLimits;
  memberId: string;
  at: Date;
}

export interface PostponedPolicy extends PolicyVersion {
  pending: PendingLimits;
  memberId: string;
}

export interface PendingSize extends PolicyVersion {
  size: StoredSize;
}

export interface DuePolicy {
  organizationId: string;
  kind: StoredKindName;
  at: Date;
}

export interface StoragePolicyRepositoryPort {
  seed(seeded: SeededPolicies): Promise<void>;
  all(organizationId: string): Promise<StoragePolicy[]>;
  find(
    organizationId: string,
    kind: StoredKindName,
  ): Promise<StoragePolicy | null>;
  set(changed: ChangedPolicy): Promise<boolean>;
  postpone(postponed: PostponedPolicy): Promise<boolean>;
  resizePending(resized: PendingSize): Promise<void>;
  undo(undone: UndonePolicy): Promise<{ revision: number } | null>;
  applyDue(due: DuePolicy): Promise<boolean>;
}
