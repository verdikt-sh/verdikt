import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface NewFlowTable {
  flow_id: string;
  name: string;
  path: string;
  request: string | null;
  task_id: string | null;
  session_id: string | null;
  created_at: Date;
}

export const NEW_FLOW_COLUMNS = {
  flow_id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  request: { kind: "text", nullable: true, optional: true },
  task_id: { kind: "text", nullable: true, optional: true },
  session_id: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<NewFlowTable>;
