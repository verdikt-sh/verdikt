import type { OnDeleted, PruneLimits } from "~/storage/domain/row-prune";

export const STORED_KINDS = [
  "conversations",
  "documents",
  "comments",
  "frictions",
  "skill-uses",
  "load",
] as const;

export const LEFTOVERS_ERASED = "leftovers of the storage were erased";

export const STORAGE_PRUNED = "the storage of a kind was pruned";

export type StoredKindName = (typeof STORED_KINDS)[number];

export const FIXED_KINDS = [
  "costs",
  "tasks",
  "automations",
  "members",
] as const;

export type FixedKindName = (typeof FIXED_KINDS)[number];

export type MeasuredKindName = StoredKindName | FixedKindName;

export const MEASURED_KINDS: readonly MeasuredKindName[] = [
  ...STORED_KINDS,
  ...FIXED_KINDS,
];

export interface StoredSize {
  bytes: number;
  count: number;
}

export interface MeasuredSize extends StoredSize {
  heldBytes: number;
}

export function heldBytesOf(size: StoredSize | MeasuredSize): number | null {
  return "heldBytes" in size ? size.heldBytes : null;
}

export interface StoredShare extends StoredSize {
  memberId: string;
  taskId: string | null;
}

export interface FixedKind {
  name: FixedKindName;
  measure(): Promise<StoredSize>;
}

export interface Leftovers {
  name: string;
  erase(before: Date, onDeleted: OnDeleted): Promise<void>;
}

export interface StoredKind {
  name: StoredKindName;
  measure(): Promise<StoredSize | MeasuredSize>;
  shares(): Promise<StoredShare[]>;
  preview(limits: PruneLimits): Promise<StoredSize | MeasuredSize>;
  prune(limits: PruneLimits, onDeleted: OnDeleted): Promise<void>;
}
