import type { StoredKindName } from "~/storage/domain/stored-kind";

interface KindPolicy {
  keep: boolean;
  maxAgeDays: number | null;
  maxBytes: number | null;
  revision: number;
}

interface KindStorage {
  kind: StoredKindName;
  bytes: number;
  count: number;
  percent: number | null;
  runningOut: boolean;
  policy: KindPolicy;
}

export interface GetStorageResponseDto {
  total: number;
  disk: { total: number; free: number } | null;
  perMonth: number | null;
  curve: { day: string; bytes: number }[];
  kinds: KindStorage[];
}
