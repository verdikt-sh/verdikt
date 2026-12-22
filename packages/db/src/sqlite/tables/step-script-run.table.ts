import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const STEP_SCRIPT_RUN_STATUSES = [
  "running",
  "success",
  "failed",
] as const;

export type StepScriptRunStatus = (typeof STEP_SCRIPT_RUN_STATUSES)[number];

export const STEP_SCRIPT_ENDINGS = [
  "code",
  "signal",
  "timeout",
  "changed",
  "untrusted",
  "worktree-failed",
  "interrupted",
  "stopped",
  "budget",
] as const;

export type StepScriptEnding = (typeof STEP_SCRIPT_ENDINGS)[number];

export interface StepScriptRunTable {
  id: string;
  run_id: string;
  seq: number;
  round: number;
  task_id: string;
  script: string;
  status: StepScriptRunStatus;
  ending: StepScriptEnding | null;
  exit_code: number | null;
  signal: string | null;
  path_seen: string | null;
  missing_command: string | null;
  log: string;
  diff: string | null;
  started_at: Date;
  ended_at: Date | null;
}

export const STEP_SCRIPT_RUN_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: false, optional: false },
  seq: { kind: "number", nullable: false, optional: false },
  round: { kind: "number", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  script: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  ending: { kind: "text", nullable: true, optional: true },
  exit_code: { kind: "number", nullable: true, optional: true },
  signal: { kind: "text", nullable: true, optional: true },
  path_seen: { kind: "text", nullable: true, optional: true },
  missing_command: { kind: "text", nullable: true, optional: true },
  log: { kind: "text", nullable: false, optional: false },
  diff: { kind: "text", nullable: true, optional: true },
  started_at: { kind: "timestamp", nullable: false, optional: false },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<StepScriptRunTable>;
