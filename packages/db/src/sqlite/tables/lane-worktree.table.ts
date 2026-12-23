import type { WorktreeStatus } from "@repo/db/sqlite/tables/worktree.table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LaneWorktreeTable {
  id: string;
  task_id: string;
  run_id: string;
  parent_seq: number;
  seq: number;
  name: string;
  path: string;
  status: WorktreeStatus;
  failure: string | null;
  state_paths: string | null;
  created_at: Date;
  updated_at: Date;
}

export const LANE_WORKTREE_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: false, optional: false },
  parent_seq: { kind: "number", nullable: false, optional: false },
  seq: { kind: "number", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  failure: { kind: "text", nullable: true, optional: true },
  state_paths: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<LaneWorktreeTable>;
