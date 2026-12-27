import {
  SYNCED_TABLE_COLUMNS,
  type SyncedTable,
} from "@repo/db/synced-table/synced-table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LabelNameTable extends SyncedTable {
  key: string;
  value: string | null;
  to_key: string | null;
  to_value: string | null;
  hidden_before: Date | null;
  sync_seq: string;
}

export const LABEL_NAME_COLUMNS = {
  ...SYNCED_TABLE_COLUMNS,
  key: { kind: "text", nullable: false, optional: false },
  value: { kind: "text", nullable: true, optional: true },
  to_key: { kind: "text", nullable: true, optional: true },
  to_value: { kind: "text", nullable: true, optional: true },
  hidden_before: { kind: "timestamp", nullable: true, optional: true },
  sync_seq: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<LabelNameTable>;
