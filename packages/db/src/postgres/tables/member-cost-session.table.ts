import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberCostSessionTable {
  org_id: string;
  member_id: string;
  session_id: string;
  task_id: string;
  agent: string;
  title: string | null;
  gaps_json: string;
  sync_seq: string;
  received_at: Date;
}

export const MEMBER_COST_SESSION_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  agent: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: true, optional: true },
  gaps_json: { kind: "text", nullable: false, optional: false },
  sync_seq: { kind: "text", nullable: false, optional: false },
  received_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberCostSessionTable>;
