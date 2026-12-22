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

export type StepScriptRunStatus = "running" | "success" | "failed";

export function isStepScriptEnding(value: string): value is StepScriptEnding {
  return STEP_SCRIPT_ENDINGS.some((ending) => ending === value);
}

export function stepScriptRunIdOf({
  runId,
  seq,
  round,
}: {
  runId: string;
  seq: number;
  round: number;
}): string {
  return `${runId}/${String(seq)}/${String(round)}`;
}
