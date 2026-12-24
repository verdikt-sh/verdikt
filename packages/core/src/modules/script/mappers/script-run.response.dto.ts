import type {
  ScriptFailure,
  ScriptLogLine,
  ScriptRunStatus,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import type {
  ScriptDiff,
  TrustQuestionKind,
} from "@repo/core/modules/trust/trust.service";

export type ScriptRunViewStatus = ScriptRunStatus | "idle" | "starting";

export interface TrustQuestionResponseDto {
  kind: TrustQuestionKind;
  fingerprint: string;
  lineCount: number;
  content: string;
  diff: ScriptDiff | null;
}

export interface ScriptRunEndResponseDto {
  failure: ScriptFailure | null;
  exitCode: number | null;
  signal: string | null;
  startedAt: string | null;
  endedAt: string | null;
  pathSeen: string | null;
}

export interface ScriptRunStateResponseDto {
  status: ScriptRunViewStatus;
  question: TrustQuestionResponseDto | null;
  runningSince: string | null;
  end: ScriptRunEndResponseDto | null;
}

export interface ScriptRunResponseDto {
  taskId: string;
  script: ScriptName;
  repoName: string;
  worktree: string;
  file: string;
  port: number | null;
  state: ScriptRunStateResponseDto;
  lines: ScriptLogLine[];
  dropped: number;
  next: number;
}

export interface ScriptRunChangeResponseDto {
  state: ScriptRunStateResponseDto | null;
  port: number | null;
  lines: ScriptLogLine[];
  dropped: number;
  next: number;
}
