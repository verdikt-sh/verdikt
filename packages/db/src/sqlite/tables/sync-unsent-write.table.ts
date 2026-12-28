import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SyncUnsentWriteTable {
  org_id: string;
  name: string;
  row_id: string;
  owner: string;
  revision: number;
  row_updated_at: Date;
  reason: string;
  attempts: number;
  first_failed_at: Date;
  next_attempt_at: Date | null;
  shown: boolean;
  overtaken: boolean;
  overtaken_args_json: string | null;
  updated_at: Date;
}

export const SYNC_UNSENT_WRITE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  row_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
  row_updated_at: { kind: "timestamp", nullable: false, optional: false },
  reason: { kind: "text", nullable: false, optional: false },
  attempts: { kind: "number", nullable: false, optional: false },
  first_failed_at: { kind: "timestamp", nullable: false, optional: false },
  next_attempt_at: { kind: "timestamp", nullable: true, optional: true },
  shown: { kind: "boolean", nullable: false, optional: false },
  overtaken: { kind: "boolean", nullable: false, optional: false },
  overtaken_args_json: { kind: "text", nullable: true, optional: true },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SyncUnsentWriteTable>;
