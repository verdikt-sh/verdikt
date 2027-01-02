import type { FlowRunStatus } from "@repo/db/sqlite/tables/flow-run.table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface FlowRunStepTable {
  run_id: string;
  seq: number;
  step_id: string;
  round: number;
  parent_seq: number | null;
  attempt: Generated<number>;
  session_id: string | null;
  input_json: string | null;
  output_json: string | null;
  answer_json: string | null;
  status: FlowRunStatus;
  started_at: Date;
  ended_at: Date | null;
  notify_failed_at: Date | null;
  budget_reached_at: Date | null;
  failure: string | null;
  exit_code: number | null;
  signal: string | null;
  start_commit: string | null;
  merge_json: string | null;
  workflow_run_id: string | null;
  workflow_session_id: string | null;
  skipped_at: Date | null;
  skipped_to: string | null;
  replaces: number | null;
}

export const FLOW_RUN_STEP_COLUMNS = {
  run_id: { kind: "text", nullable: false, optional: false },
  seq: { kind: "number", nullable: false, optional: false },
  step_id: { kind: "text", nullable: false, optional: false },
  round: { kind: "number", nullable: false, optional: false },
  parent_seq: { kind: "number", nullable: true, optional: true },
  attempt: { kind: "number", nullable: false, optional: true },
  session_id: { kind: "text", nullable: true, optional: true },
  input_json: { kind: "text", nullable: true, optional: true },
  output_json: { kind: "text", nullable: true, optional: true },
  answer_json: { kind: "text", nullable: true, optional: true },
  status: { kind: "text", nullable: false, optional: false },
  started_at: { kind: "timestamp", nullable: false, optional: false },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
  notify_failed_at: { kind: "timestamp", nullable: true, optional: true },
  budget_reached_at: { kind: "timestamp", nullable: true, optional: true },
  failure: { kind: "text", nullable: true, optional: true },
  exit_code: { kind: "number", nullable: true, optional: true },
  signal: { kind: "text", nullable: true, optional: true },
  start_commit: { kind: "text", nullable: true, optional: true },
  merge_json: { kind: "text", nullable: true, optional: true },
  workflow_run_id: { kind: "text", nullable: true, optional: true },
  workflow_session_id: { kind: "text", nullable: true, optional: true },
  skipped_at: { kind: "timestamp", nullable: true, optional: true },
  skipped_to: { kind: "text", nullable: true, optional: true },
  replaces: { kind: "number", nullable: true, optional: true },
} as const satisfies TableColumns<FlowRunStepTable>;
