import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const WORKTREE_STATUSES = ["creating", "ready", "failed"] as const;

export type WorktreeStatus = (typeof WORKTREE_STATUSES)[number];

export const WORKTREE_KINDS = ["worktree", "checkout"] as const;

export type WorktreeKind = (typeof WORKTREE_KINDS)[number];

export interface WorktreeTable {
  task_id: string;
  repo_id: string | null;
  path: string;
  branch: string;
  detached_commit: string | null;
  status: WorktreeStatus;
  kind: WorktreeKind;
  failure: string | null;
  created_at: Date;
  updated_at: Date;
  start_ref: string | null;
  launch_note: string | null;
}

export const WORKTREE_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  repo_id: { kind: "text", nullable: true, optional: true },
  path: { kind: "text", nullable: false, optional: false },
  branch: { kind: "text", nullable: false, optional: false },
  detached_commit: { kind: "text", nullable: true, optional: true },
  status: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  failure: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  start_ref: { kind: "text", nullable: true, optional: true },
  launch_note: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<WorktreeTable>;
