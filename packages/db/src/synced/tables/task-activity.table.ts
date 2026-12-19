import {
  SYNCED_TABLE_COLUMNS,
  type SyncedTable,
} from "@repo/db/synced-table/synced-table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskActivityTable extends SyncedTable {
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
}

export const TASK_ACTIVITY_COLUMNS = {
  ...SYNCED_TABLE_COLUMNS,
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
} as const satisfies TableColumns<TaskActivityTable>;
