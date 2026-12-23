import type { Session, SubFlowRun, SubStep, TaskRun } from "@repo/sdk";

import { statusLook } from "~/lib/run-status";

export type RunAttention = {
  steps: number;
  failed: boolean;
  sessions: readonly Session[];
};

export type StepsAttention = Omit<RunAttention, "sessions">;

type AttentionStep = SubStep & { sub?: SubFlowRun | null };

type AttentionScope = {
  sessions: readonly Session[];
  on: boolean;
};

export const NO_ATTENTION: RunAttention = {
  steps: 0,
  failed: false,
  sessions: [],
};

export function runIsOn(run: Pick<TaskRun | SubFlowRun, "status">): boolean {
  return !statusLook(run.status).over;
}

export function scopeIn(
  { sessions, on }: AttentionScope,
  sub: SubFlowRun,
): AttentionScope {
  return { sessions, on: on && runIsOn(sub) };
}

function stoppedOn(step: SubStep): boolean {
  const variant = step.variants?.find(({ seq }) => seq === step.seq);
  return (
    step.status === "failed" ||
    variant?.budgetReached === true ||
    variant?.status === "failed"
  );
}

function summed(parts: readonly RunAttention[]): RunAttention {
  return {
    steps: parts.reduce((total, part) => total + part.steps, 0),
    failed: parts.some((part) => part.failed),
    sessions: parts.flatMap((part) => part.sessions),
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
    steps: step.status === "suspended" ? 1 : 0,
    failed: on && stoppedOn(step),
    sessions:
      target.kind === "session"
        ? sessions.filter(({ id }) => id === target.sessionId)
        : [],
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
  runs: readonly Pick<TaskRun, "steps" | "status">[],
): StepsAttention {
  const { steps, failed } = summed(
    runs.map((run) =>
      attentionOf({ sessions: [], on: runIsOn(run) }, run.steps),
    ),
  );
  return { steps, failed };
}
