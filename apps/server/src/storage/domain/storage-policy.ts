import type { StoredKindName } from "~/storage/domain/stored-kind";

export interface StorageLimits {
  keep: boolean;
  maxAgeDays: number | null;
  maxBytes: number | null;
}

export interface StoragePolicy extends StorageLimits {
  kind: StoredKindName;
  revision: number;
  confirmed: boolean;
}

export function firstPolicy(
  kind: StoredKindName,
  conversationsMaxBytes: number,
): StoragePolicy {
  const isCapped = kind === "conversations";
  const keep = !isCapped || conversationsMaxBytes > 0;
  return {
    kind,
    keep,
    maxAgeDays: null,
    maxBytes: isCapped && keep ? conversationsMaxBytes : null,
    revision: 1,
    confirmed: false,
  };
}
