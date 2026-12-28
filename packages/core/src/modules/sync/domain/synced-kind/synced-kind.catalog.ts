import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface SyncedKind {
  table: SyncTable;
  carriesContent: boolean;
  hasChildren: boolean;
  dated: boolean;
  whenRefused: "kept" | "given-back";
}

const KEPT = { dated: true, whenRefused: "kept" } as const;

export const SYNCED_KINDS: Record<SyncedName, SyncedKind> = {
  "task.save": {
    table: "task",
    carriesContent: false,
    hasChildren: true,
    ...KEPT,
  },
  "commentThread.save": {
    table: "comment_thread",
    carriesContent: false,
    hasChildren: true,
    ...KEPT,
  },
  "commentThread.resolve": {
    table: "comment_thread",
    carriesContent: false,
    hasChildren: false,
    ...KEPT,
  },
  "comment.save": {
    table: "comment",
    carriesContent: false,
    hasChildren: false,
    ...KEPT,
  },
  "document.save": {
    table: "document",
    carriesContent: true,
    hasChildren: false,
    ...KEPT,
  },
  "taskActivity.save": {
    table: "task_activity",
    carriesContent: false,
    hasChildren: false,
    ...KEPT,
  },
  "automation.save": {
    table: "automation_copy",
    carriesContent: false,
    hasChildren: false,
    ...KEPT,
  },
  "task.label": {
    table: "task",
    carriesContent: false,
    hasChildren: false,
    dated: false,
    whenRefused: "given-back",
  },
  "labelName.save": {
    table: "label_name",
    carriesContent: false,
    hasChildren: false,
    dated: true,
    whenRefused: "given-back",
  },
};
