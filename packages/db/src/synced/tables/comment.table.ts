import {
  SYNCED_TABLE_COLUMNS,
  type SyncedTable,
} from "@repo/db/synced-table/synced-table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CommentTable extends SyncedTable {
  thread_id: string;
  body: string;
  edited_at: Date | null;
  written_with: string | null;
}

export const COMMENT_COLUMNS = {
  ...SYNCED_TABLE_COLUMNS,
  thread_id: { kind: "text", nullable: false, optional: false },
  body: { kind: "text", nullable: false, optional: false },
  edited_at: { kind: "timestamp", nullable: true, optional: true },
  written_with: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<CommentTable>;
