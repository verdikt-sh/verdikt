import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FlowStepStartTable {
  org_id: string;
  id: string;
  member_id: string;
  at: Date;
  flow: string;
  flow_level: string;
  flow_run: string;
  task_id: string;
  flow_step: number;
  flow_steps: number;
  repo: string | null;
  created_at: Date;
}

export const FLOW_STEP_START_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  at: { kind: "timestamp", nullable: false, optional: false },
  flow: { kind: "text", nullable: false, optional: false },
  flow_level: { kind: "text", nullable: false, optional: false },
  flow_run: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  flow_step: { kind: "number", nullable: false, optional: false },
  flow_steps: { kind: "number", nullable: false, optional: false },
  repo: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FlowStepStartTable>;
