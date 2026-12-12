import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { ColumnType } from "kysely";

export interface SyncCounterTable {
  org_id: string;
  sync_seq: string;
  directory_seq: ColumnType<string, string | undefined, string>;
  storage_seq: ColumnType<
    string | null,
    string | null | undefined,
    string | null
  >;
}

export const SYNC_COUNTER_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  sync_seq: { kind: "text", nullable: false, optional: false },
  directory_seq: { kind: "text", nullable: false, optional: true },
  storage_seq: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<SyncCounterTable>;
