import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SyncWithdrawalTable {
  org_id: string;
  name: string;
  row_id: string;
  owner: string;
  args_json: string;
  created_at: Date;
  sent_at: Date | null;
}

export const SYNC_WITHDRAWAL_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  row_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  args_json: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  sent_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<SyncWithdrawalTable>;
