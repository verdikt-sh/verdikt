import type { TaskRun } from "@repo/sdk";

export type TaskRowKey = `task:${string}`;

export type SessionRowKey = `session:${string}/${string}`;

export type NewSessionRowKey = `new-session:${string}`;

export type RunRowKey = `run:${string}/${string}`;

export type StepRowKey = `step:${string}/${string}/${number}`;

export function taskRowKey(taskId: string): TaskRowKey {
  return `task:${taskId}`;
}

export function sessionRowKey(
  taskId: string,
  sessionId: string,
): SessionRowKey {
  return `session:${taskId}/${sessionId}`;
}

export function newSessionRowKey(taskId: string): NewSessionRowKey {
  return `new-session:${taskId}`;
}

export function runRowKey(taskId: string, runId: string): RunRowKey {
  return `run:${taskId}/${runId}`;
}

export function stepRowKey({
  taskId,
  runId,
  seq,
}: {
  taskId: string;
  runId: string;
  seq: number;
}): StepRowKey {
  return `step:${taskId}/${runId}/${seq}`;
}

export function rowKeysOf(run: TaskRun): string[] {
  return run.steps.map((step) =>
    step.target.kind === "session"
      ? sessionRowKey(run.taskId, step.target.sessionId)
      : stepRowKey({ ...run, seq: step.seq }),
  );
}

export function runRowHolding(
  runs: readonly TaskRun[],
  key: string | null,
): RunRowKey | null {
  if (key === null) return null;
  const run = runs.find((candidate) => rowKeysOf(candidate).includes(key));
  return run === undefined ? null : runRowKey(run.taskId, run.runId);
}
