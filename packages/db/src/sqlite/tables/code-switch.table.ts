import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CodeSwitchTable {
  task_id: string;
  run_id: string | null;
  state: string;
  from_branch: string | null;
  to_branch: string;
  created: boolean;
  now_commit: string;
  target_commit: string;
  created_at: Date;
  updated_at: Date;
}

export const CODE_SWITCH_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: true, optional: true },
  state: { kind: "text", nullable: false, optional: false },
  from_branch: { kind: "text", nullable: true, optional: true },
  to_branch: { kind: "text", nullable: false, optional: false },
  created: { kind: "boolean", nullable: false, optional: false },
  now_commit: { kind: "text", nullable: false, optional: false },
  target_commit: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<CodeSwitchTable>;
