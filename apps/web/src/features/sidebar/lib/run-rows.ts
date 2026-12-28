import type { SubFlowRun, Task, TaskRun } from "@repo/sdk";

import {
  heldRowKey,
  rowKeysOf,
  runRowKey,
  type SessionRowKey,
  sessionRowKey,
  type StepRowKey,
  stepRowKey,
  subRowKeysOf,
} from "~/features/sidebar/lib/row-keys";
import {
  atLoopLimit,
  attentionOf,
  runIsOn,
  scopeIn,
} from "~/features/sidebar/lib/run-attention";
import {
  agentShown,
  type RowPosition,
  type RowRun,
  type RunLine,
  runLinesOf,
  type SubShown,
  subStepsOf,
} from "~/features/sidebar/lib/run-lines";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { variantRows } from "~/features/sidebar/lib/variant-rows";
import { agentLabelOf } from "~/lib/agent-label";
import {
  flowStepLabel,
  MERGE_ALL_PARTS,
  workflowStepName,
} from "~/lib/flow-step";
import { stepLabel } from "~/lib/step-runs";
import type { WorkflowStepShown } from "~/lib/workflow-status";

export type RunsShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  runs: readonly TaskRun[];
  open: string | null;
};

function agentRow(
  { run, step }: { run: RowRun; step: RunLine["step"] },
  position: RowPosition,
): TreeRow[] {
  const { resolving, target } = step;
  if (resolving === null || target.kind !== "session") {
    return [];
  }
  return [
    {
      kind: "variant",
      key: sessionRowKey(run.taskId, target.sessionId),
      label: resolving.does,
      mark: agentLabelOf(resolving),
      agent: agentShown(run, step),
      runAgent: run.agent,
      colour: null,
      open: { kind: "session", sessionId: target.sessionId },
      worktree: null,
      attention: attentionOf(run, [step]),
      ...position,
      runId: run.runId,
    },
  ];
}

export function runRows(
  task: Task,
  {
    run,
    ...place
  }: {
    run: TaskRun;
    off: boolean;
    shown: RunsShown;
    setSize: number;
    posInSet: number;
  },
): TreeRow[] {
  const key = runRowKey(task.id, run.runId);
  const holdsOpen =
    place.shown.open !== null &&
    rowKeysOf(run).includes(heldRowKey(place.shown.open));
  const expanded =
    place.shown.expanded.has(key) ||
    (!place.shown.folded.has(key) && (runIsOn(run) || holdsOpen));
  const shownRun = { ...run, on: runIsOn(run), sessions: task.sessions };
  const row: TreeRow = {
    kind: "run",
    key,
    taskId: task.id,
    taskOff: place.off,
    run,
    numbered: run.numbered,
    expanded,
    attention: expanded ? null : attentionOf(shownRun, run.steps),
    setSize: place.setSize,
    posInSet: place.posInSet,
  };
  if (!expanded) return [row];
  const lines = runLinesOf(shownRun);
  return [
    row,
    ...lines.flatMap((line, index) =>
      stepRowsOf(task, {
        run: shownRun,
        line,
        shown: place.shown,
        position: {
          parent: key,
          level: 3,
          taskId: task.id,
          taskOff: place.off,
          setSize: lines.length,
          posInSet: index + 1,
        },
      }),
    ),
  ];
}

function stepRowsOf(
  task: Task,
  {
    run,
    line: { step, label, kept },
    shown,
    position,
  }: {
    run: RowRun;
    line: RunLine;
    shown: SubShown;
    position: RowPosition;
  },
): TreeRow[] {
  if (step.variants !== null && !kept) {
    return variantRows({ run, step, shown }, position);
  }
  if (step.resolving !== null) {
    return agentRow({ run, step }, position);
  }
  const { target, sub } = step;
  if (target.kind === "session") {
    const session = task.sessions.find(({ id }) => id === target.sessionId);
    if (session === undefined) return [];
    const key = sessionRowKey(task.id, session.id);
    const workflow =
      step.workflow === null || position.level === 4
        ? null
        : {
            runId: run.runId,
            seq: step.seq,
            running: step.status === "running",
          };
    return [
      {
        kind: "session",
        key,
        label: stepLabel(
          step.workflow === null
            ? session.title
            : workflowStepName(step.workflow),
          step,
        ),
        agent: agentShown(run, step),
        session,
        workflow,
        expanded:
          workflow === null ? null : workflowOpen({ key, workflow }, shown),
        ...position,
      },
    ];
  }
  const stepKey = stepRowKey({
    taskId: task.id,
    runId: run.runId,
    seq: step.seq,
  });
  const open =
    sub === null
      ? null
      : subFlowOpen({ key: stepKey, taskId: task.id, sub }, shown);
  const title = stepLabel(
    step.merge === null ? step.stepId : MERGE_ALL_PARTS,
    step,
  );
  return [
    {
      kind: "step",
      key: stepKey,
      label:
        label ?? (sub === null ? title : flowStepLabel(title, sub.flowName)),
      agent: label === null ? agentShown(run, step) : null,
      runId: run.runId,
      step: atLoopLimit(step, run) ? { ...step, status: "waiting" } : step,
      kept,
      expanded: open,
      attention:
        sub === null || open === true
          ? null
          : attentionOf(subRunOf(run, sub), sub.steps),
      ...position,
    },
    ...(sub === null || open !== true
      ? []
      : subRowsOf(task, { run, sub, key: stepKey, shown, position })),
  ];
}

function subRowsOf(
  task: Task,
  {
    run,
    sub,
    key,
    shown,
    position,
  }: {
    run: RowRun;
    sub: SubFlowRun;
    key: StepRowKey;
    shown: SubShown;
    position: RowPosition;
  },
): TreeRow[] {
  const child = subRunOf(run, sub);
  const lines = runLinesOf(child);
  return lines.flatMap((line, index) =>
    stepRowsOf(task, {
      run: child,
      line,
      shown,
      position: {
        parent: key,
        level: 4,
        taskId: task.id,
        taskOff: position.taskOff,
        setSize: lines.length,
        posInSet: index + 1,
      },
    }),
  );
}

function subRunOf(run: RowRun, sub: SubFlowRun): RowRun {
  return {
    taskId: run.taskId,
    agent: run.agent,
    ...scopeIn(run, sub),
    ...subStepsOf(sub),
  };
}

function subFlowOpen(
  { key, taskId, sub }: { key: StepRowKey; taskId: string; sub: SubFlowRun },
  shown: SubShown,
): boolean {
  if (shown.expanded.has(key)) return true;
  if (shown.folded.has(key)) return false;
  return (
    runIsOn(sub) ||
    (shown.open !== null && subRowKeysOf(taskId, sub).includes(shown.open))
  );
}

function workflowOpen(
  { key, workflow }: { key: SessionRowKey; workflow: WorkflowStepShown },
  shown: SubShown,
): boolean {
  if (shown.expanded.has(key)) return true;
  if (shown.folded.has(key)) return false;
  return (
    workflow.running ||
    (shown.open !== null &&
      shown.open !== key &&
      heldRowKey(shown.open) === key)
  );
}
