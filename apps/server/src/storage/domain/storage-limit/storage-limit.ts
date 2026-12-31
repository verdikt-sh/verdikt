import { afterDelay, isLower } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

export interface PendingTotal {
  maxBytes: number;
  effectiveAt: Date;
}

export interface StorageLimit {
  maxBytes: number | null;
  revision: number;
  pending: PendingTotal | null;
}

export const NO_STORAGE_LIMIT: StorageLimit = {
  maxBytes: null,
  revision: 0,
  pending: null,
};

export interface KindRoom {
  kind: StoredKindName;
  bytes: number;
}

export interface StoredTotal {
  total: number;
  deletable: readonly KindRoom[];
}

export interface TotalToFree extends StoredTotal {
  maxBytes: number | null;
}

export interface AskedLimit {
  current: StorageLimit;
  maxBytes: number | null;
  at: Date;
  stored: StoredTotal;
}

export function askedMaxBytes({
  maxBytes,
  pending,
}: StorageLimit): number | null {
  return pending?.maxBytes ?? maxBytes;
}

export function isDeletionInVain({
  maxBytes,
  total,
  deletable,
}: TotalToFree): boolean {
  const freed = deletable.reduce((sum, { bytes }) => sum + bytes, 0);
  return maxBytes !== null && total - freed >= maxBytes;
}

export function postponed({
  current,
  maxBytes,
  at,
  stored,
}: AskedLimit): PendingTotal | null {
  if (maxBytes === null || maxBytes === current.maxBytes) {
    return null;
  }
  const mayDeleteAgain =
    stored.total > maxBytes &&
    isDeletionInVain({ ...stored, maxBytes: current.maxBytes });
  return mayDeleteAgain || isLower(maxBytes, current.maxBytes)
    ? { maxBytes, effectiveAt: afterDelay(at) }
    : null;
}

export function bytesToFree(asked: TotalToFree): number {
  return roomToMake(asked).reduce((sum, { bytes }) => sum + bytes, 0);
}

export function leastRooms(
  rooms: readonly KindRoom[],
  others: readonly KindRoom[],
): KindRoom[] {
  return rooms.flatMap(({ kind, bytes }) => {
    const other = others.find((one) => one.kind === kind);
    return other === undefined
      ? []
      : [{ kind, bytes: Math.min(bytes, other.bytes) }];
  });
}

export function takesMore(
  rooms: readonly KindRoom[],
  current: readonly KindRoom[],
): boolean {
  return rooms.some(
    ({ kind, bytes }) =>
      bytes > (current.find((one) => one.kind === kind)?.bytes ?? 0),
  );
}

export function roomToMake({
  maxBytes,
  total,
  deletable,
}: TotalToFree): KindRoom[] {
  let over = maxBytes === null ? 0 : total - maxBytes;
  if (over <= 0 || isDeletionInVain({ maxBytes, total, deletable })) {
    return [];
  }
  const freed: KindRoom[] = [];
  const replaced = deletable.filter(
    ({ kind }) => kind === "replaced-documents",
  );
  for (const { kind, bytes } of replaced) {
    const taken = Math.min(over, bytes);
    over -= taken;
    freed.push({ kind, bytes: taken });
  }
  const others = deletable.filter(({ kind }) => kind !== "replaced-documents");
  const held = others.reduce((sum, { bytes }) => sum + bytes, 0);
  const share = held === 0 ? 0 : Math.min(1, over / held);
  freed.push(
    ...others.map(({ kind, bytes }) => ({
      kind,
      bytes: Math.min(bytes, Math.ceil(bytes * share)),
    })),
  );
  return freed.filter(({ bytes }) => bytes > 0);
}
