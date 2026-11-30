import {
  SYNCED_TABLE_COLUMNS,
  type SyncedTable,
} from "@repo/db/synced-table/synced-table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { ColumnType } from "kysely";

export interface TaskTable extends SyncedTable {
  title: string;
  repo_name: string;
  repo_remote: ColumnType<
    string | null,
    string | null | undefined,
    string | null
  >;
  branch: string | null;
  position: number;
  state: ColumnType<string, string | undefined, string>;
  pinned: ColumnType<boolean, boolean | undefined, boolean>;
  archived_at: Date | null;
  archived_documents: number | null;
}

export const TASK_COLUMNS = {
  ...SYNCED_TABLE_COLUMNS,
  title: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: false, optional: false },
  repo_remote: { kind: "text", nullable: true, optional: true },
  branch: { kind: "text", nullable: true, optional: true },
  position: { kind: "number", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: true },
  pinned: { kind: "boolean", nullable: false, optional: true },
  archived_at: { kind: "timestamp", nullable: true, optional: true },
  archived_documents: { kind: "number", nullable: true, optional: true },
} as const satisfies TableColumns<TaskTable>;
