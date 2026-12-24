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

export function stepScriptEndingOf({
  stopped,
  timedOut,
  signal,
}: {
  stopped: boolean;
  timedOut: boolean;
  signal: string | null;
}): StepScriptEnding {
  if (stopped) {
    return "stopped";
  }
  if (timedOut) {
    return "timeout";
  }
  return signal === null ? "code" : "signal";
}

export interface StepScriptRunKey {
  runId: string;
  seq: number;
  attempt: number;
}

export function stepScriptRunIdOf({
  runId,
  seq,
  attempt,
}: StepScriptRunKey): string {
  return `${runId}/${String(seq)}/${String(attempt)}`;
}

export function stepScriptRunKeyOf(id: string): StepScriptRunKey {
  const [runId = "", seq = "", attempt = ""] = id.split("/");
  return { runId, seq: Number(seq), attempt: Number(attempt) };
}
