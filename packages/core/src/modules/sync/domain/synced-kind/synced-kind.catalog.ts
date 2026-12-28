import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface SyncedKind {
  table: SyncTable;
  carriesContent: boolean;
  hasChildren: boolean;
}

export const SYNCED_KINDS: Record<SyncedName, SyncedKind> = {
  "task.save": { table: "task", carriesContent: false, hasChildren: true },
  "commentThread.save": {
    table: "comment_thread",
    carriesContent: false,
    hasChildren: true,
  },
  "commentThread.resolve": {
    table: "comment_thread",
    carriesContent: false,
    hasChildren: false,
  },
  "comment.save": {
    table: "comment",
    carriesContent: false,
    hasChildren: false,
  },
  "document.save": {
    table: "document",
    carriesContent: true,
    hasChildren: false,
  },
  "taskActivity.save": {
    table: "task_activity",
    carriesContent: false,
    hasChildren: false,
  },
  "automation.save": {
    table: "automation_copy",
    carriesContent: false,
    hasChildren: false,
  },
};
