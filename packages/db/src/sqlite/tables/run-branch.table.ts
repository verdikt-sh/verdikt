import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface RunBranchTable {
  task_id: string;
  run_key: string;
  branch: string;
  updated_at: Date;
}

export const RUN_BRANCH_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  run_key: { kind: "text", nullable: false, optional: false },
  branch: { kind: "text", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<RunBranchTable>;
