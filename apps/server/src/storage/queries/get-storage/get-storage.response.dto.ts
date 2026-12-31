import type { StorageLimits } from "~/storage/domain/storage-policy";
import type {
  FixedKindName,
  StoredKindName,
  StoredSize,
} from "~/storage/domain/stored-kind";

interface KindPolicy extends StorageLimits {
  revision: number;
}

interface KindPending extends StoredSize {
  effectiveAt: Date;
  replaces: StorageLimits;
}

interface FixedKindStorage extends StoredSize {
  kind: FixedKindName;
}

export interface TotalLimit {
  maxBytes: number | null;
  percent: number | null;
  runningOut: boolean;
  revision: number;
  pending: {
    effectiveAt: Date;
    bytes: number;
    replaces: number | null;
  } | null;
}

export interface KindStorage {
  kind: StoredKindName;
  bytes: number;
  count: number;
  percent: number | null;
  runningOut: boolean;
  policy: KindPolicy;
  heldBytes: number | null;
  canStop: boolean;
  pending: KindPending | null;
}

export interface GetStorageResponseDto {
  total: number;
  disk: { total: number; free: number } | null;
  perMonth: number | null;
  curve: { day: string; bytes: number }[];
  kinds: KindStorage[];
  fixedKinds: FixedKindStorage[];
  limit: TotalLimit;
  heldUntil: Date | null;
}
