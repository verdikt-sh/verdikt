import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export const FLOW_RUN_STATUSES = [
  "running",
  "suspended",
  "waiting",
  "failed",
  "success",
  "canceled",
  "interrupted",
] as const;

export type FlowRunStatus = (typeof FLOW_RUN_STATUSES)[number];

export const FLOW_RUN_LEVELS = ["organisation", "project", "personal"] as const;

export type FlowRunLevel = (typeof FLOW_RUN_LEVELS)[number];

export interface FlowRunTable {
  id: string;
  task_id: string;
  flow_name: string;
  flow_level: FlowRunLevel;
  flow_repo_path: string | null;
  flow_source: string | null;
  flow_snapshot: string;
  status: FlowRunStatus;
  started_at: Date;
  ended_at: Date | null;
  paused_at: Date | null;
  kept_results: string | null;
  run_key: string | null;
  parent_run_id: string | null;
  parent_seq: number | null;
  updated_at: Date;
  version: Generated<number>;
}

export const FLOW_RUN_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  flow_name: { kind: "text", nullable: false, optional: false },
  flow_level: { kind: "text", nullable: false, optional: false },
  flow_repo_path: { kind: "text", nullable: true, optional: true },
  flow_source: { kind: "text", nullable: true, optional: true },
  flow_snapshot: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  started_at: { kind: "timestamp", nullable: false, optional: false },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
  paused_at: { kind: "timestamp", nullable: true, optional: true },
  kept_results: { kind: "text", nullable: true, optional: true },
  run_key: { kind: "text", nullable: true, optional: true },
  parent_run_id: { kind: "text", nullable: true, optional: true },
  parent_seq: { kind: "number", nullable: true, optional: true },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  version: { kind: "number", nullable: false, optional: true },
} as const satisfies TableColumns<FlowRunTable>;
