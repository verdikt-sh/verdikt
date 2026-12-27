import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskLabelFoundTable {
  task_id: string;
  key: string;
  value: string | null;
  found_by: string;
  run_id: string | null;
  found_at: Date;
}

export const TASK_LABEL_FOUND_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  key: { kind: "text", nullable: false, optional: false },
  value: { kind: "text", nullable: true, optional: true },
  found_by: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: true, optional: true },
  found_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<TaskLabelFoundTable>;
