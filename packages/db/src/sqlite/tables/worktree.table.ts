import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const WORKTREE_STATUSES = ["creating", "ready", "failed"] as const;

export type WorktreeStatus = (typeof WORKTREE_STATUSES)[number];

export interface WorktreeTable {
  task_id: string;
  repo_id: string;
  path: string;
  branch: string;
  status: WorktreeStatus;
  failure: string | null;
  base_ref: string | null;
  base_commit: string | null;
  base_remote: string | null;
  base_fetch: string | null;
  base_fetched_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const WORKTREE_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  repo_id: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  branch: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  failure: { kind: "text", nullable: true, optional: true },
  base_ref: { kind: "text", nullable: true, optional: true },
  base_commit: { kind: "text", nullable: true, optional: true },
  base_remote: { kind: "text", nullable: true, optional: true },
  base_fetch: { kind: "text", nullable: true, optional: true },
  base_fetched_at: { kind: "timestamp", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<WorktreeTable>;
