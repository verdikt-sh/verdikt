import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";

export const UNSENT_REASONS = [
  "server-error",
  "timeout",
  "rejected",
  "unreadable",
  "parent-missing",
  "content-missing",
  "not-owner",
  "not-understood",
  "invalid",
  "too-large",
  "overtaken",
] as const;

export type UnsentReason = (typeof UNSENT_REASONS)[number];

export const UNSENT_KINDS = [
  "task",
  "thread",
  "comment",
  "resolution",
  "document",
  "activity",
  "automation",
  "label",
  "label-name",
] as const;

export type UnsentKind = (typeof UNSENT_KINDS)[number];

export type SyncedName = SyncOutbox["name"];

export interface UnsentRule {
  retry: "soon" | "slowly" | "on-change" | "never";
  shown: "after-tries" | "at-once";
  mayBeReceived: boolean;
  waitsForParent: boolean;
  ignored: {
    deletions: boolean;
    names: readonly SyncedName[];
    evenIfParentHere: boolean;
  };
}

export interface UnsentKey {
  orgId: string;
  name: SyncedName;
  rowId: string;
}
