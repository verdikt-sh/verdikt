import type { Session, SubFlowRun, SubStep, TaskRun } from "@repo/sdk";

import { statusLook } from "~/lib/run-status";

export type RunAttention = {
  steps: number;
  failed: boolean;
  sessions: readonly Session[];
  past: readonly string[];
};

export type StepsAttention = Omit<RunAttention, "sessions">;

type AttentionStep = SubStep & { sub?: SubFlowRun | null };

type AttentionScope = {
  sessions: readonly Session[];
  on: boolean;
  stop: TaskRun["stop"];
  steps: readonly SubStep[];
};

export const NO_ATTENTION: RunAttention = {
  steps: 0,
  failed: false,
  sessions: [],
  past: [],
};

export function runIsOn(run: Pick<TaskRun | SubFlowRun, "status">): boolean {
  return !statusLook(run.status).over;
}

export function scopeIn(
  { sessions, on }: AttentionScope,
  sub: SubFlowRun,
): AttentionScope {
  return {
    sessions,
    on: on && runIsOn(sub),
    stop: sub.stop,
    steps: sub.steps,
  };
}

function playedBeside(step: SubStep, other: SubStep): boolean {
  return (
    other.stepId === step.stepId &&
    other.round === step.round &&
    (step.item !== null || step.variants !== null)
  );
}

function wentPast(step: SubStep, steps: readonly SubStep[]): boolean {
  return steps.some(
    (other) => other.seq > step.seq && !playedBeside(step, other),
  );
}

function sessionLeftBy(
  { seq, target }: SubStep,
  { steps }: AttentionScope,
): string[] {
  if (target.kind !== "session") return [];
  const { sessionId } = target;
  const playedAgain = steps.some(
    (other) =>
      other.seq > seq &&
      other.target.kind === "session" &&
      other.target.sessionId === sessionId,
  );
  return playedAgain ? [] : [sessionId];
}

export function atLoopLimit(
  step: SubStep,
  { stop, steps }: Pick<AttentionScope, "stop" | "steps">,
): boolean {
  return stop?.kind === "limit" && !wentPast(step, steps);
}

function stoppedOn(step: SubStep, scope: AttentionScope): boolean {
  const { stop, steps } = scope;
  if (wentPast(step, steps) || atLoopLimit(step, scope)) return false;
  if (step.status === "interrupted") return true;
  const variant = step.variants?.find(({ seq }) => seq === step.seq);
  if (variant === undefined) return step.status === "failed";
  return (
    stop?.kind === "failed" &&
    (step.status === "failed" ||
      variant.budgetReached ||
      variant.status === "failed")
  );
}

function awaitsAVersion(
  { merge }: SubStep,
  { on }: Pick<AttentionScope, "on">,
): boolean {
  return on && merge?.failure === "choice" && merge.agent === null;
}

function needsYou(step: SubStep, scope: AttentionScope): boolean {
  const { stop, steps } = scope;
  return (
    step.status === "suspended" ||
    awaitsAVersion(step, scope) ||
    atLoopLimit(step, scope) ||
    (stop?.kind === "needs" && !wentPast(step, steps))
  );
}

function summed(parts: readonly RunAttention[]): RunAttention {
  return {
    steps: parts.reduce((total, part) => total + part.steps, 0),
    failed: parts.some((part) => part.failed),
    sessions: parts.flatMap((part) => part.sessions),
    past: parts.flatMap((part) => part.past),
  };
}

function stepAttention(
  step: AttentionStep,
  scope: AttentionScope,
): RunAttention {
  if (step.kept) return NO_ATTENTION;
  const { sessions, on } = scope;
  const { target, sub } = step;
  const own: RunAttention = {
    steps: needsYou(step, scope) ? 1 : 0,
    failed: on && stoppedOn(step, scope),
    sessions:
      target.kind === "session"
        ? sessions.filter(({ id }) => id === target.sessionId)
        : [],
    past: !on || wentPast(step, scope.steps) ? sessionLeftBy(step, scope) : [],
  };
  if (sub === undefined || sub === null) return own;
  return summed([own, attentionOf(scopeIn(scope, sub), sub.steps)]);
}

export function attentionOf(
  scope: AttentionScope,
  steps: readonly AttentionStep[],
): RunAttention {
  return summed(steps.map((step) => stepAttention(step, scope)));
}

export function groupAttention(parts: readonly RunAttention[]): RunAttention {
  return { ...NO_ATTENTION, failed: summed(parts).failed };
}

export function runsAttention(
  runs: readonly Pick<TaskRun, "steps" | "status" | "stop">[],
): StepsAttention {
  const { steps, failed, past } = summed(
    runs.map((run) =>
      attentionOf({ ...run, sessions: [], on: runIsOn(run) }, run.steps),
    ),
  );
  return { steps, failed, past };
}
