import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberTaskActivityTable {
  id: string;
  org_id: string;
  owner: string;
  flow_name: string | null;
  personal: boolean;
  run_status: string | null;
  step_name: string | null;
  step_round: number;
  step_index: number;
  step_count: number;
  sessions: number;
  working: number;
  needs_input: number;
  failed: number;
  updated_at: Date;
}

export const MEMBER_TASK_ACTIVITY_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  flow_name: { kind: "text", nullable: true, optional: true },
  personal: { kind: "boolean", nullable: false, optional: false },
  run_status: { kind: "text", nullable: true, optional: true },
  step_name: { kind: "text", nullable: true, optional: true },
  step_round: { kind: "number", nullable: false, optional: false },
  step_index: { kind: "number", nullable: false, optional: false },
  step_count: { kind: "number", nullable: false, optional: false },
  sessions: { kind: "number", nullable: false, optional: false },
  working: { kind: "number", nullable: false, optional: false },
  needs_input: { kind: "number", nullable: false, optional: false },
  failed: { kind: "number", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberTaskActivityTable>;
