import type { FlowRunStatus } from "@repo/db/sqlite/tables/flow-run.table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FlowStepAttemptTable {
  run_id: string;
  seq: number;
  attempt: number;
  session_id: string | null;
  status: FlowRunStatus | null;
  failure: string | null;
  exit_code: number | null;
  signal: string | null;
  started_at: Date;
  ended_at: Date | null;
}

export const FLOW_STEP_ATTEMPT_COLUMNS = {
  run_id: { kind: "text", nullable: false, optional: false },
  seq: { kind: "number", nullable: false, optional: false },
  attempt: { kind: "number", nullable: false, optional: false },
  session_id: { kind: "text", nullable: true, optional: true },
  status: { kind: "text", nullable: true, optional: true },
  failure: { kind: "text", nullable: true, optional: true },
  exit_code: { kind: "number", nullable: true, optional: true },
  signal: { kind: "text", nullable: true, optional: true },
  started_at: { kind: "timestamp", nullable: false, optional: false },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<FlowStepAttemptTable>;
