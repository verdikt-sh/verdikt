import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FlowChangeTable {
  flow_id: string;
  task_id: string;
  session_id: string;
  before: string | null;
  created_at: Date;
}

export const FLOW_CHANGE_COLUMNS = {
  flow_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  before: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FlowChangeTable>;
