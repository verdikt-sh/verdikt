import type {
  AgentName,
  SubFlowRun,
  Task,
  TaskRun,
  TaskRunStep,
  WorkflowPhase,
} from "@repo/sdk";

import {
  heldRowKey,
  type PhaseRowKey,
  phaseRowKey,
  rowKeysOf,
  type RunRowKey,
  runRowKey,
  type SessionRowKey,
  sessionRowKey,
  type StepRowKey,
  stepRowKey,
  subRowKeysOf,
  variantRowKey,
  variantsRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  attentionOf,
  groupAttention,
  NO_ATTENTION,
  runIsOn,
  scopeIn,
} from "~/features/sidebar/lib/run-attention";
import type { TreeRow, VariantOpen } from "~/features/sidebar/lib/tree-rows";
import { type AgentLabel, agentLabel } from "~/lib/agent";
import { agentLabelOf } from "~/lib/agent-label";
import { flowStepLabel, MERGE_ALL_PARTS } from "~/lib/flow-entries";
import { STEP } from "~/lib/flow-node";
import { formatCounted } from "~/lib/format";
import { LANE_OUTCOMES } from "~/lib/lanes";
import { runNumberLabel } from "~/lib/run-again";
import { stepLabel, subFlowAt } from "~/lib/step-runs";
import {
  type RunVariant,
  variantCountOf,
  variantDotOf,
  variantMarkOf,
  variantPlaceOf,
} from "~/lib/step-variants";
import type { WorkflowStepShown } from "~/lib/workflow-status";

export type RunsShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  runs: readonly TaskRun[];
  open: string | null;
};

export type PhaseRow = {
  kind: "phase";
  key: PhaseRowKey;
  parent: SessionRowKey;
  level: 4;
  taskId: string;
  sessionId: string;
  taskOff: boolean;
  phase: WorkflowPhase;
  setSize: number;
  posInSet: number;
};

type PhasesOf = (step: {
  runId: string;
  seq: number;
}) => readonly WorkflowPhase[];

type RunLine = { step: TaskRunStep; label: string | null; kept: boolean };

type RowRun = Pick<TaskRun, "runId" | "taskId" | "agent" | "keptFrom"> & {
  steps: readonly TaskRunStep[];
  on: boolean;
  sessions: readonly Task["sessions"][number][];
};

type RowPosition = {
  parent: RunRowKey | StepRowKey;
  level: 3 | 4;
  taskId: string;
  taskOff: boolean;
  setSize: number;
  posInSet: number;
};

type SubShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  open: string | null;
};

function runLinesOf(run: RowRun): RunLine[] {
  const lines: RunLine[] = [];
  let kept: TaskRunStep[] = [];
  const fold = (): void => {
    const [first] = kept;
    if (first !== undefined) {
      const from =
        run.keptFrom === null ? "an earlier run" : runNumberLabel(run.keptFrom);
      lines.push({
        step: first,
        label:
          kept.length === 1
            ? null
            : `${formatCounted(kept.length, STEP)} from ${from}`,
        kept: true,
      });
    }
    kept = [];
  };
  for (const step of run.steps) {
    const last = lines.at(-1)?.step;
    if (
      step.variants !== null &&
      last?.variants !== null &&
      last?.stepId === step.stepId
    ) {
      continue;
    }
    if (step.kept) {
      kept.push(step);
    } else {
      fold();
      lines.push({ step, label: null, kept: false });
    }
  }
  fold();
  return lines;
}

function asideOf(variants: readonly RunVariant[]): string | null {
  const kept = variants.find((variant) => variant.kept === "kept");
  return kept === undefined ? variantPlaceOf(variants) : `${kept.label} kept`;
}

function openOf(run: RowRun, variant: RunVariant): VariantOpen {
  const { seq } = variant;
  if (seq === null) return null;
  const target = run.steps.find((step) => step.seq === seq)?.target;
  return variant.kept !== "not-kept" && target?.kind === "session"
    ? { kind: "session", sessionId: target.sessionId }
    : { kind: "step", seq };
}

function laneMarksOf(run: RowRun, step: TaskRunStep): string[] | null {
  if (step.join !== "all") return null;
  const merge = run.steps.find(
    (other) => other.seq > step.seq && other.merge !== null,
  )?.merge;
  return merge?.lanes.map(({ outcome }) => LANE_OUTCOMES[outcome]) ?? null;
}

function variantAgentOf(run: RowRun, { seq }: RunVariant): AgentLabel | null {
  const played = run.steps.find((step) => step.seq === seq);
  return played === undefined ? null : agentShown(run, played);
}

function variantRows(
  { run, step }: { run: RowRun; step: TaskRunStep },
  position: RowPosition,
): TreeRow[] {
  const variants = step.variants ?? [];
  const key = variantsRowKey({ ...run, seq: step.seq });
  const child = { ...position, runId: run.runId, setSize: variants.length };
  const marks = laneMarksOf(run, step);
  const attentions = variants.map((variant) =>
    attentionOf(
      run,
      run.steps.filter(({ seq }) => seq === variant.seq),
    ),
  );
  return [
    {
      kind: "variants",
      key,
      label: `${step.stepId} · ${variantCountOf(variants, step.join)}`,
      aside: asideOf(variants),
      attention: groupAttention([attentionOf(run, [step]), ...attentions]),
      ...position,
      runId: run.runId,
    },
    ...variants.map((variant, index): TreeRow => {
      const open = openOf(run, variant);
      return {
        kind: "variant",
        key:
          open === null
            ? variantRowKey({ ...run, seq: step.seq }, variant.rank)
            : open.kind === "session"
              ? sessionRowKey(run.taskId, open.sessionId)
              : stepRowKey({ ...run, seq: open.seq }),
        label: variant.label,
        mark:
          marks?.[index] ??
          variantMarkOf(variant, subFlowAt(run.steps, variant.seq)),
        agent: variantAgentOf(run, variant),
        colour: variantDotOf(variant),
        open,
        worktree: variant.worktree,
        attention: attentions[index] ?? NO_ATTENTION,
        ...child,
        posInSet: index + 1,
      };
    }),
  ];
}

function agentRow(
  { run, step }: { run: RowRun; step: TaskRunStep },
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
      agent: null,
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
    return variantRows({ run, step }, position);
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
            : `${step.stepId} · workflow ${step.workflow}`,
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
      step,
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
    runId: sub.runId,
    taskId: run.taskId,
    agent: run.agent,
    keptFrom: null,
    steps: sub.steps.map((subStep) => ({ ...subStep, sub: null })),
    ...scopeIn(run, sub),
  };
}

function agentShown(
  run: Pick<TaskRun, "agent">,
  step: { agent: AgentName | null },
): AgentLabel | null {
  return step.agent === null || step.agent === run.agent
    ? null
    : agentLabel(step.agent);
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

export function phasesShown(rows: readonly TreeRow[]): WorkflowStepShown[] {
  return rows.flatMap((row) =>
    row.kind === "session" && row.expanded === true && row.workflow !== null
      ? [row.workflow]
      : [],
  );
}

export function withPhaseRows(
  rows: readonly TreeRow[],
  phasesOf: PhasesOf,
): TreeRow[] {
  return rows.flatMap((row): TreeRow[] => {
    if (row.kind !== "session" || row.expanded !== true) return [row];
    if (row.workflow === null) return [row];
    const phases = phasesOf(row.workflow);
    return [
      row,
      ...phases.map((phase, index): PhaseRow => ({
        kind: "phase",
        key: phaseRowKey({
          taskId: row.taskId,
          sessionId: row.session.id,
          index: phase.index,
        }),
        parent: row.key,
        level: 4,
        taskId: row.taskId,
        sessionId: row.session.id,
        taskOff: row.taskOff,
        phase,
        setSize: phases.length,
        posInSet: index + 1,
      })),
    ];
  });
}
