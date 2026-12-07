import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FlowRunTable {
  session_id: string;
  flow_ref: string;
  flow_snapshot: string;
  step_index: number;
  next_session_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export const FLOW_RUN_COLUMNS = {
  session_id: { kind: "text", nullable: false, optional: false },
  flow_ref: { kind: "text", nullable: false, optional: false },
  flow_snapshot: { kind: "text", nullable: false, optional: false },
  step_index: { kind: "number", nullable: false, optional: false },
  next_session_id: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FlowRunTable>;
