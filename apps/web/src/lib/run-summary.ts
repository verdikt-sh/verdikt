import type {
  StepsOfRun,
  StepTarget,
  SubFlowRun,
  SubStep,
  TaskRun,
} from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";
import { runLook, waitingSubFlowOf } from "~/lib/run-look";
import { stepPlace } from "~/lib/run-status";
import { roundText, runStepNameOf, withRound } from "~/lib/step-runs";

export type RunSummary = {
  text: string;
  place: string | null;
  answers: StepTarget | null;
};

export function stepToOpen(sub: SubFlowRun): SubStep | null {
  const failed =
    sub.stop?.kind === "failed"
      ? sub.steps.findLast(({ status }) => status === "failed")
      : undefined;
  return failed ?? sub.steps.at(-1) ?? null;
}

export function runSummary(run: TaskRun, steps: StepsOfRun | null): RunSummary {
  if (run.status === "success")
    return { text: "Done", place: null, answers: null };
  const look = runLook(run);
  const row = steps?.steps[run.stepIndex] ?? null;
  const stepId = row?.id ?? null;
  const stepRun =
    run.steps.findLast((step) => stepId !== null && step.stepId === stepId) ??
    run.steps.at(-1) ??
    null;
  const waiting = waitingSubFlowOf(run.steps);
  const opened = waiting === null ? stepRun : stepToOpen(waiting.sub);
  const answers =
    !look.over && opened?.status === "suspended" ? opened.target : null;
  const name = row === null ? (stepRun?.stepId ?? "") : runStepNameOf(row);
  if (look.stopped) {
    return { text: `${look.label} at ${name}`, place: null, answers };
  }
  const round = row === null || stepRun === null ? "" : roundText(row, stepRun);
  return {
    text: withRound(
      name,
      waiting === null ? round : waiting.look.label.toLowerCase(),
    ),
    place: capitalized(stepPlace(run.stepIndex, run.stepCount)),
    answers,
  };
}
