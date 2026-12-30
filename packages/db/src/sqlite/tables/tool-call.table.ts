import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ToolCallTable {
  id: string;
  root: string;
  tool: string;
  fingerprint: string;
  org_id: string | null;
  caller: "person" | "agent" | "flow";
  task_id: string | null;
  session_id: string | null;
  run_id: string | null;
  step_seq: number | null;
  step_attempt: number | null;
  caller_name: string | null;
  runs_in: string | null;
  arguments: string;
  status: "waiting" | "running" | "passed" | "failed" | "refused";
  ending:
    | "code"
    | "signal"
    | "timeout"
    | "stopped"
    | "interrupted"
    | "not-started"
    | "refused"
    | null;
  exit_code: number | null;
  failure: string | null;
  result: string | null;
  log: string;
  created_at: Date;
  started_at: Date | null;
  ended_at: Date | null;
}

export const TOOL_CALL_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  root: { kind: "text", nullable: false, optional: false },
  tool: { kind: "text", nullable: false, optional: false },
  fingerprint: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: true, optional: true },
  caller: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: true, optional: true },
  session_id: { kind: "text", nullable: true, optional: true },
  run_id: { kind: "text", nullable: true, optional: true },
  step_seq: { kind: "number", nullable: true, optional: true },
  step_attempt: { kind: "number", nullable: true, optional: true },
  caller_name: { kind: "text", nullable: true, optional: true },
  runs_in: { kind: "text", nullable: true, optional: true },
  arguments: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  ending: { kind: "text", nullable: true, optional: true },
  exit_code: { kind: "number", nullable: true, optional: true },
  failure: { kind: "text", nullable: true, optional: true },
  result: { kind: "text", nullable: true, optional: true },
  log: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  started_at: { kind: "timestamp", nullable: true, optional: true },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<ToolCallTable>;
