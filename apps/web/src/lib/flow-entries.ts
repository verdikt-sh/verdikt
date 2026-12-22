import type { FlowRun, FlowRunStep, TaskRun, TaskRunStep } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";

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

const RERUN_STEP: FlowEntry = {
  id: "rerun-step",
  label: "Run this step again",
  shortcut: null,
  link: null,
};

export const MERGE_ALL_PARTS = "merge · all parts";

function openGraph(taskId: string): FlowEntry {
  return {
    id: "open-graph",
    label: "Open flow graph",
    shortcut: "toggle-flow-graph",
    link: graphLink(taskId, null),
  };
}

function showInGraph(taskId: string, stepId: string): FlowEntry {
  return {
    id: "show-in-graph",
    label: "Show in the graph",
    shortcut: null,
    link: graphLink(taskId, stepId),
  };
}

function argsShown(args: string): string {
  const shown = args.replaceAll("$ARGUMENTS", "…");
  return shown.length > ARGS_SHOWN
    ? `${shown.slice(0, ARGS_SHOWN - 1).trimEnd()}…`
    : shown;
}

export function flowStepLabel(step: string, flowName: string): string {
  return `${step} · /${flowName}`;
}

export function stepLabel(step: FlowRunStep): string {
  if (step.kind === "script") {
    return `./${step.path}`;
  }
  if (step.kind === "ask") {
    return step.question;
  }
  if (step.kind === "choose") {
    return step.question ?? step.id;
  }
  if (step.kind === "merge") {
    return MERGE_ALL_PARTS;
  }
  if (step.kind === "flow") {
    return flowStepLabel(step.id, step.flow);
  }
  if (step.kind === "workflow") {
    return step.args === null
      ? `workflow ${step.workflow}`
      : `workflow ${step.workflow} ${argsShown(step.args)}`;
  }
  return step.args === null
    ? `/${step.skill}`
    : `/${step.skill} ${argsShown(step.args)}`;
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
    !flow.done &&
    flow.stop === null &&
    !(flow.next !== null && upcomingStepOf(flow) !== undefined) &&
    flow.missing.length === 0
  );
}

export function rerunOffered(flow: FlowRun): boolean {
  return (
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
  const shown = showInGraph(run.taskId, step.stepId);
  return current && flow !== null && flow.seq === step.seq && rerunOffered(flow)
    ? [RERUN_STEP, shown]
    : [shown];
}
