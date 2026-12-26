import type { FlowRun, FlowRunStep, TaskRun, TaskRunStep } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { runStepTitleOf } from "~/lib/flow-step";
import { graphLink } from "~/lib/task-view-search";

export type FlowEntryId =
  | "next-step"
  | "open-graph"
  | "rerun-step"
  | "show-in-graph";

type GraphLink = ReturnType<typeof graphLink>;

export type FlowEntry = {
  id: FlowEntryId;
  label: string;
  shortcut: ShortcutId | null;
  link: GraphLink | null;
};

const ARGS_SHOWN = 40;

const REFERENCE = /\$ARGUMENTS|\$\{\{.*?\}\}/gu;

const RERUN_STEP: FlowEntry = {
  id: "rerun-step",
  label: "Run this step again",
  shortcut: null,
  link: null,
};

function openGraph(taskId: string): FlowEntry {
  return {
    id: "open-graph",
    label: "Open flow graph",
    shortcut: "toggle-flow-graph",
    link: graphLink(taskId),
  };
}

function showInGraph(
  { taskId, runId }: Pick<TaskRun, "taskId" | "runId">,
  stepId: string,
): FlowEntry {
  return {
    id: "show-in-graph",
    label: "Show in the graph",
    shortcut: null,
    link: graphLink(taskId, { step: stepId, runId }),
  };
}

function argsShown(args: string): string {
  const shown = args.replaceAll(REFERENCE, "…");
  return shown.length > ARGS_SHOWN
    ? `${shown.slice(0, ARGS_SHOWN - 1).trimEnd()}…`
    : shown;
}

export function stepLabel(step: FlowRunStep): string {
  const title = runStepTitleOf(step);
  return step.kind === "skill" && step.args !== null
    ? `${title} ${argsShown(step.args)}`
    : title;
}

export function upcomingStepOf(flow: FlowRun): FlowRunStep | undefined {
  return flow.upcoming === null ? undefined : flow.steps[flow.upcoming];
}

export function nextStepLabel(flow: FlowRun): string {
  const next = upcomingStepOf(flow);
  return next === undefined ? "Next step" : `Next step: ${stepLabel(next)}`;
}

export function nextStepOffered(flow: FlowRun): boolean {
  return (
    flow.status !== "failed" &&
    flow.status !== "canceled" &&
    !flow.done &&
    flow.stop === null &&
    !(flow.next !== null && upcomingStepOf(flow) !== undefined) &&
    flow.missing.length === 0
  );
}

function pausedAfterSuccess(flow: FlowRun): boolean {
  return (
    flow.stop?.kind === "paused" &&
    flow.steps[flow.stepIndex]?.status === "success"
  );
}

export function rerunOffered(flow: FlowRun): boolean {
  return (
    !pausedAfterSuccess(flow) &&
    (flow.status === "waiting" || flow.status === "interrupted") &&
    flow.stop?.kind !== "needs" &&
    flow.stop?.kind !== "limit"
  );
}

export function taskRunOf(
  runs: readonly TaskRun[],
  taskId: string,
): TaskRun | null {
  return runs.findLast((run) => run.taskId === taskId) ?? null;
}

export function sessionStepOf(
  runs: readonly TaskRun[],
  { taskId, sessionId }: { taskId: string; sessionId: string },
): { run: TaskRun; step: TaskRunStep } | null {
  for (const run of runs.toReversed()) {
    const step = run.steps.findLast((played) =>
      [played, ...(played.sub?.steps ?? [])].some(
        ({ target }) =>
          target.kind === "session" && target.sessionId === sessionId,
      ),
    );
    if (run.taskId === taskId && step !== undefined) return { run, step };
  }
  return null;
}

export function currentSessionOf(run: TaskRun): string | null {
  const target = run.steps.at(-1)?.target;
  return target?.kind === "session" ? target.sessionId : null;
}

export function flowEntriesOf({
  taskId,
  flow,
  canAdvance,
}: {
  taskId: string;
  flow: FlowRun | null;
  canAdvance: boolean;
}): readonly FlowEntry[] {
  return flow !== null && canAdvance && nextStepOffered(flow)
    ? [
        {
          id: "next-step",
          label: nextStepLabel(flow),
          shortcut: "next-flow-step",
          link: null,
        },
        openGraph(taskId),
      ]
    : [openGraph(taskId)];
}

export function taskFlowEntries({
  run,
  flow,
  worktreeReady,
}: {
  run: TaskRun | null;
  flow: FlowRun | null;
  worktreeReady: boolean;
}): readonly FlowEntry[] {
  return run === null
    ? []
    : flowEntriesOf({ taskId: run.taskId, flow, canAdvance: worktreeReady });
}

export function stepSessionEntries({
  run,
  step,
  flow,
}: {
  run: TaskRun;
  step: TaskRunStep;
  flow: FlowRun | null;
}): readonly FlowEntry[] {
  const current = run.steps.at(-1)?.seq === step.seq;
  const shown = showInGraph(run, step.stepId);
  return current && flow !== null && flow.seq === step.seq && rerunOffered(flow)
    ? [RERUN_STEP, shown]
    : [shown];
}
