import type { Occurrence, StepTarget, SubFlowRun, TaskRun } from "@repo/sdk";

export type TaskRowKey = `task:${string}`;

export type SessionRowKey = `session:${string}/${string}`;

export type NewSessionRowKey = `new-session:${string}`;

export type RunRowKey = `run:${string}/${string}`;

export type StepRowKey = `step:${string}/${string}/${number}`;

export type VariantsRowKey = `variants:${string}/${string}/${number}`;

export type VariantRowKey = `variant:${string}/${string}/${number}/${number}`;

export type PhaseRowKey = `phase:${string}/${string}/${number}`;

export type AutomationRowKey = `automation:${string}`;

export type OccurrenceRowKey = `occurrence:${string}`;

export type MoreRunsRowKey = `more-runs:${string}`;

const PHASE_PREFIX = "phase:";

export function taskRowKey(taskId: string): TaskRowKey {
  return `task:${taskId}`;
}

export function automationRowKey(automationId: string): AutomationRowKey {
  return `automation:${automationId}`;
}

export function occurrenceRowKey({
  id,
  task,
}: Pick<Occurrence, "id" | "task">): OccurrenceRowKey | TaskRowKey {
  return task === null ? `occurrence:${id}` : taskRowKey(task.id);
}

export function moreRunsRowKey(automationId: string): MoreRunsRowKey {
  return `more-runs:${automationId}`;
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

export function variantsRowKey({
  taskId,
  runId,
  seq,
}: {
  taskId: string;
  runId: string;
  seq: number;
}): VariantsRowKey {
  return `variants:${taskId}/${runId}/${seq}`;
}

export function variantRowKey(
  { taskId, runId, seq }: { taskId: string; runId: string; seq: number },
  rank: number,
): VariantRowKey {
  return `variant:${taskId}/${runId}/${seq}/${rank}`;
}

export function phaseRowKey({
  taskId,
  sessionId,
  index,
}: {
  taskId: string;
  sessionId: string;
  index: number;
}): PhaseRowKey {
  return `phase:${taskId}/${sessionId}/${index}`;
}

export function heldRowKey(key: string): string {
  if (!key.startsWith(PHASE_PREFIX)) return key;
  return `session:${key.slice(PHASE_PREFIX.length, key.lastIndexOf("/"))}`;
}

function targetRowKey(
  { taskId, runId }: { taskId: string; runId: string },
  step: { seq: number; target: StepTarget },
): string {
  return step.target.kind === "session"
    ? sessionRowKey(taskId, step.target.sessionId)
    : stepRowKey({ taskId, runId, seq: step.seq });
}

export function subRowKeysOf(taskId: string, sub: SubFlowRun): string[] {
  return sub.steps.map((step) => targetRowKey({ taskId, ...sub }, step));
}

export function rowKeysOf(
  run: Pick<TaskRun, "taskId" | "runId" | "steps">,
): string[] {
  return run.steps.flatMap((step) => [
    targetRowKey(run, step),
    ...(step.sub === null ? [] : subRowKeysOf(run.taskId, step.sub)),
  ]);
}

export function runRowHolding(
  runs: readonly TaskRun[],
  key: string | null,
): RunRowKey | null {
  if (key === null) return null;
  const held = heldRowKey(key);
  const run = runs.find((candidate) => rowKeysOf(candidate).includes(held));
  return run === undefined ? null : runRowKey(run.taskId, run.runId);
}

export function runAt(runs: readonly TaskRun[], key: string): TaskRun | null {
  return runs.find((run) => runRowKey(run.taskId, run.runId) === key) ?? null;
}

export function stepRowHolding(
  runs: readonly TaskRun[],
  key: string | null,
): StepRowKey | null {
  if (key === null) return null;
  for (const run of runs) {
    const step = run.steps.find(
      ({ sub }) => sub !== null && subRowKeysOf(run.taskId, sub).includes(key),
    );
    if (step !== undefined) return stepRowKey({ ...run, seq: step.seq });
  }
  return null;
}
