import type { StorageLimits } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

interface AskedPolicy extends StorageLimits {
  revision: number;
}

export interface GetStoragePoliciesResponseDto {
  kinds: {
    kind: StoredKindName;
    policy: AskedPolicy;
    pending: { effectiveAt: Date; replaces: StorageLimits } | null;
  }[];
  limit: {
    maxBytes: number | null;
    revision: number;
    pending: { effectiveAt: Date; replaces: number | null } | null;
  };
  heldUntil: Date | null;
  now: Date;
}
