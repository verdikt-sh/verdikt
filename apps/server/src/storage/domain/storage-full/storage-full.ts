import {
  limitsInForce,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

export interface StorageFull {
  isEverything: boolean;
  kinds: StoredKindName[];
}

interface MeasuredStorage {
  policies: readonly StoragePolicy[];
  bytesOf: (kind: StoredKindName) => number;
  total: number;
  maxTotal: number | null;
}

const TOTAL_STOPS_FROM = 0.95;

export function fullKinds({
  policies,
  bytesOf,
  total,
  maxTotal,
}: MeasuredStorage): StoredKindName[] {
  const isTotalReached =
    maxTotal !== null && total >= maxTotal * TOTAL_STOPS_FROM;
  return policies.flatMap((policy) => {
    const { keep, whenFull, maxBytes } = limitsInForce(policy);
    const isReached =
      isTotalReached || (maxBytes !== null && bytesOf(policy.kind) >= maxBytes);
    return keep && whenFull === "stop" && isReached ? [policy.kind] : [];
  });
}
