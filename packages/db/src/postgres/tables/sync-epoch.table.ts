import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SyncEpochTable {
  id: string;
  org_id: string;
  ordinal: number;
  started_seq: string;
  started_at: Date;
}

export const SYNC_EPOCH_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  ordinal: { kind: "number", nullable: false, optional: false },
  started_seq: { kind: "text", nullable: false, optional: false },
  started_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SyncEpochTable>;
