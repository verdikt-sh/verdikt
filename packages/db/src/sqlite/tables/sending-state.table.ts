import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SendingStateTable {
  org_id: string;
  member_id: string;
  kinds_json: string;
  created_at: Date;
  updated_at: Date;
}

export const SENDING_STATE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  kinds_json: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SendingStateTable>;
