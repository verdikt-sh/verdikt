import type { StorageLimits } from "~/storage/domain/storage-policy";

export const STORED_KINDS = [
  "conversations",
  "documents",
  "comments",
  "frictions",
  "skill-uses",
  "load",
] as const;

export type StoredKindName = (typeof STORED_KINDS)[number];

export interface StoredSize {
  bytes: number;
  count: number;
}

export interface StoredKind {
  name: StoredKindName;
  measure(): Promise<StoredSize>;
  preview(limits: StorageLimits): Promise<StoredSize>;
  prune(limits: StorageLimits): Promise<void>;
}
