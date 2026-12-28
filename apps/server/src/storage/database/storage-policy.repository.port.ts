import type {
  StorageLimits,
  StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

export const STORAGE_POLICY_REPOSITORY = Symbol("STORAGE_POLICY_REPOSITORY");

export interface SeededPolicies {
  organizationId: string;
  policies: readonly StoragePolicy[];
  at: Date;
}

export interface ChangedPolicy {
  organizationId: string;
  kind: StoredKindName;
  limits: StorageLimits;
  revision: number;
  memberId: string;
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
}
