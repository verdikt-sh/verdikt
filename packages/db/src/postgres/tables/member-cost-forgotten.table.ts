import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberCostForgottenTable {
  org_id: string;
  member_id: string;
  task_id: string;
  sync_seq: string;
  forgotten_at: Date;
}

export const MEMBER_COST_FORGOTTEN_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  sync_seq: { kind: "text", nullable: false, optional: false },
  forgotten_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberCostForgottenTable>;
