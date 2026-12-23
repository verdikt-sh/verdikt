import type {
  StepScriptDiff,
  StepScriptLogLine,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import type {
  StepScriptEnding,
  StepScriptRunStatus,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";

export interface StepScriptLogResponseDto {
  lines: StepScriptLogLine[];
  dropped: number;
  next: number;
}

export interface StepScriptRunResponseDto {
  id: string;
  runId: string;
  seq: number;
  attempt: number;
  script: string;
  status: StepScriptRunStatus;
  starting: boolean;
  ending: StepScriptEnding | null;
  exitCode: number | null;
  signal: string | null;
  pathSeen: string | null;
  missingCommand: string | null;
  log: StepScriptLogResponseDto;
  diff: StepScriptDiff | null;
  startedAt: string;
  endedAt: string | null;
  worktree: string | null;
  port: number | null;
}

export interface StepScriptRunRowResponseDto {
  seq: number;
  attempt: number;
  ending: StepScriptEnding | null;
  exitCode: number | null;
  startedAt: string;
  endedAt: string | null;
}
