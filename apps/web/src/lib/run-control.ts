import type { FlowRun, FlowRunStep, RunStatus } from "@repo/sdk";

import { runsInSession, runStepTitleOf } from "~/lib/flow-step";
import { formatCount } from "~/lib/format";
import { statusLook } from "~/lib/run-status";

type ReplayedStep = {
  index: number;
  step: FlowRunStep;
  note: string;
};

export type RestartPlan = {
  title: string;
  summary: string;
  replayed: readonly ReplayedStep[];
  input: string | null;
  confirm: string;
};

type RunControlled = Pick<FlowRun, "status" | "stop" | "paused">;

export function isOver(status: RunStatus): boolean {
  return statusLook(status).over;
}

export function isStepCut(flow: FlowRun): boolean {
  return (
    flow.status === "interrupted" &&
    flow.steps[flow.stepIndex]?.status === "interrupted"
  );
}

function isInterruptedHere(flow: FlowRun): boolean {
  return isStepCut(flow) && (flow.skipTo !== null || flow.conflict !== null);
}

export function retryOffered(flow: FlowRun): boolean {
  return flow.stop?.kind === "failed" || isInterruptedHere(flow);
}

export function skipOffered(flow: FlowRun): boolean {
  return (
    flow.conflict === null &&
    (retryOffered(flow) || flow.stop?.kind === "needs")
  );
}

export function retriedWithOthers(flow: FlowRun): boolean {
  return (
    flow.status === "interrupted" &&
    flow.skipTo === null &&
    flow.reruns.length > 0
  );
}

export function pauseOffered(flow: RunControlled): boolean {
  return (
    !isOver(flow.status) &&
    flow.status !== "interrupted" &&
    !flow.paused &&
    flow.stop?.kind !== "failed" &&
    flow.stop?.kind !== "needs"
  );
}

export function resumeOffered(flow: RunControlled): boolean {
  return flow.paused;
}

export function stopOffered(flow: RunControlled): boolean {
  return !isOver(flow.status);
}

export function againOffered(
  flow: Pick<FlowRun, "status" | "parent">,
): boolean {
  return isOver(flow.status) && flow.parent === null;
}

export function restartOffered({
  status,
  parent,
}: Pick<FlowRun, "status" | "parent">): boolean {
  return status !== "running" && !(isOver(status) && parent !== null);
}

export function playedSteps(
  flow: FlowRun,
): readonly { index: number; step: FlowRunStep }[] {
  return flow.steps
    .map((step, index) => ({ index, step }))
    .filter(({ step }) => step.status !== null);
}

export function stepName(step: FlowRunStep): string {
  if (step.kind === "skill") return step.skill;
  return step.kind === "workflow" ? runStepTitleOf(step) : step.id;
}

function noteOf(step: FlowRunStep, first: boolean): string {
  if (first) {
    const round = formatCount(step.round + 2);
    return runsInSession(step)
      ? `new session, round ${round}`
      : `runs again, round ${round}`;
  }
  return step.status === null
    ? "not run yet"
    : "ran before · its results stay as an old round";
}

function stepsText(from: number, to: number): string {
  return from === to
    ? `Step ${formatCount(from)}`
    : `Steps ${formatCount(from)} to ${formatCount(to)}`;
}

export function restartPlan(flow: FlowRun, index: number): RestartPlan | null {
  const step = flow.steps[index];
  if (step === undefined) {
    return null;
  }
  const count = flow.steps.length;
  const name = stepName(step);
  const replays = `${stepsText(index + 1, count)} ${index + 1 === count ? "runs" : "run"} again, with the flow as it was when the run started.`;
  const kept =
    index === 0
      ? ""
      : ` ${stepsText(1, index)} ${index === 1 ? "keeps its" : "keep their"} results.`;
  return {
    title: `Restart /${flow.flowName} from ${name}?`,
    summary: `${replays}${kept}`,
    replayed: flow.steps.slice(index).map((each, at) => ({
      index: index + at,
      step: each,
      note: noteOf(each, at === 0),
    })),
    input: runsInSession(step) ? (step.args ?? "") : null,
    confirm: `Restart from ${name}`,
  };
}
