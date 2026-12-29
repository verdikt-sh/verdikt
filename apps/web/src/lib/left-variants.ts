import type { StepTarget, SubStep, TaskRun, TaskRunStep } from "@repo/sdk";

import { sameTarget } from "~/lib/step-runs";
import type { RunVariant } from "~/lib/step-variants";

export type LeftVariant = {
  variant: RunVariant;
  kept: string;
  target: StepTarget;
  isStep: boolean;
};

type PlayedRun = {
  runId: string;
  above: TaskRunStep | null;
  steps: readonly SubStep[];
};

type Choice = { runId: string; seq: number; stepId: string };

function playedRunsOf(runs: readonly TaskRun[]): PlayedRun[] {
  return runs.flatMap((run) => [
    { runId: run.runId, above: null, steps: run.steps },
    ...run.steps.flatMap((step) =>
      step.sub === null
        ? []
        : [{ runId: step.sub.runId, above: step, steps: step.sub.steps }],
    ),
  ]);
}

function leftVariantOf(
  step: SubStep,
  { isStep }: Pick<LeftVariant, "isStep">,
): LeftVariant | null {
  const variant = step.variants?.find(({ seq }) => seq === step.seq);
  const kept = step.variants?.find((other) => other.kept === "kept")?.label;
  return variant?.kept === "not-kept" && kept !== undefined
    ? { variant, kept, target: step.target, isStep }
    : null;
}

export function leftVariantAt(
  runs: readonly TaskRun[],
  target: StepTarget,
): LeftVariant | null {
  for (const { runId, above, steps } of playedRunsOf(runs)) {
    const step = steps.findLast((candidate) =>
      target.kind === "step"
        ? runId === target.runId && candidate.seq === target.seq
        : sameTarget(candidate.target, target),
    );
    if (step !== undefined) {
      return (
        leftVariantOf(step, { isStep: true }) ??
        (above === null ? null : leftVariantOf(above, { isStep: false }))
      );
    }
  }
  return null;
}

export function variantSessionsOf(
  runs: readonly TaskRun[],
  runId: string,
): readonly string[] | null {
  const played = playedRunsOf(runs).filter((run) => run.runId === runId);
  return played.length === 0
    ? null
    : played.flatMap(({ steps }) =>
        steps.flatMap(({ variants, target }) =>
          variants !== null && target.kind === "session"
            ? [target.sessionId]
            : [],
        ),
      );
}

export function variantTargetOf(
  { runId, steps }: { runId: string; steps: readonly SubStep[] },
  {
    variant: { seq, kept },
    sessions,
  }: { variant: RunVariant; sessions: readonly { id: string }[] },
): StepTarget | null {
  if (seq === null) return null;
  const target = steps.find((step) => step.seq === seq)?.target;
  return target?.kind === "session" &&
    (kept === null || sessions.some(({ id }) => id === target.sessionId))
    ? target
    : { kind: "step", runId, seq };
}

function choiceOf(
  runs: readonly TaskRun[],
  { runId, seq, stepId }: Choice,
): { run: PlayedRun; variants: readonly RunVariant[] } | null {
  const run = playedRunsOf(runs).find((played) => played.runId === runId);
  const step = run?.steps.findLast(
    (candidate) => candidate.seq < seq && candidate.stepId === stepId,
  );
  return run === undefined ? null : { run, variants: step?.variants ?? [] };
}

export function variantsOfChoice(
  runs: readonly TaskRun[],
  choice: Choice,
): readonly RunVariant[] {
  return choiceOf(runs, choice)?.variants ?? [];
}

export function variantsPickedFrom(
  runs: readonly TaskRun[],
  { sessions, ...choice }: Choice & { sessions: readonly { id: string }[] },
): { variant: RunVariant; target: StepTarget | null }[] {
  const found = choiceOf(runs, choice);
  return found === null
    ? []
    : found.variants.map((variant) => ({
        variant,
        target: variantTargetOf(found.run, { variant, sessions }),
      }));
}
