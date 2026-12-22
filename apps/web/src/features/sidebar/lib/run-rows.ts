import type { Task, TaskRun, TaskRunStep } from "@repo/sdk";

import {
  type RunRowKey,
  rowKeysOf,
  runRowKey,
  sessionRowKey,
  stepRowKey,
  variantRowKey,
  variantsRowKey,
} from "~/features/sidebar/lib/row-keys";
import type { TreeRow, VariantOpen } from "~/features/sidebar/lib/tree-rows";
import { STEP } from "~/lib/flow-node";
import { formatCounted } from "~/lib/format";
import { runNumberLabel } from "~/lib/run-again";
import { statusLook } from "~/lib/run-status";
import {
  stepLabel,
  variantCountOf,
  variantDotOf,
  variantMarkOf,
  variantPlaceOf,
} from "~/lib/step-runs";

export type RunsShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  runs: readonly TaskRun[];
  open: string | null;
};

type RunLine = { step: TaskRunStep; label: string | null; kept: boolean };

type RunVariant = NonNullable<TaskRunStep["variants"]>[number];

type Placed = {
  parent: RunRowKey;
  taskId: string;
  taskOff: boolean;
  setSize: number;
  posInSet: number;
};

export function runIsOn(run: TaskRun): boolean {
  return !statusLook(run.status).over;
}

function runLinesOf(run: TaskRun): RunLine[] {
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

function openOf(run: TaskRun, variant: RunVariant): VariantOpen {
  const { seq } = variant;
  if (seq === null) return null;
  const target = run.steps.find((step) => step.seq === seq)?.target;
  return variant.kept !== "not-kept" && target?.kind === "session"
    ? { kind: "session", sessionId: target.sessionId }
    : { kind: "step", seq };
}

function variantRows(
  { run, step }: { run: TaskRun; step: TaskRunStep },
  position: Placed,
): TreeRow[] {
  const variants = step.variants ?? [];
  const key = variantsRowKey({ ...run, seq: step.seq });
  const child = { ...position, runId: run.runId, setSize: variants.length };
  return [
    {
      kind: "variants",
      key,
      label: `${step.stepId} · ${variantCountOf(variants)}`,
      aside: asideOf(variants),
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
        mark: variantMarkOf(variant),
        colour: variantDotOf(variant),
        open,
        ...child,
        posInSet: index + 1,
      };
    }),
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
    place.shown.open !== null && rowKeysOf(run).includes(place.shown.open);
  const expanded =
    place.shown.expanded.has(key) ||
    (!place.shown.folded.has(key) && (runIsOn(run) || holdsOpen));
  const row: TreeRow = {
    kind: "run",
    key,
    taskId: task.id,
    taskOff: place.off,
    run,
    numbered: run.numbered,
    expanded,
    setSize: place.setSize,
    posInSet: place.posInSet,
  };
  if (!expanded) return [row];
  const lines = runLinesOf(run);
  const setSize = lines.length;
  return [
    row,
    ...lines.flatMap(({ step, label, kept }, index): TreeRow[] => {
      const position: Placed = {
        parent: key,
        taskId: task.id,
        taskOff: place.off,
        setSize,
        posInSet: index + 1,
      };
      if (step.variants !== null && !kept) {
        return variantRows({ run, step }, position);
      }
      const { target } = step;
      if (target.kind === "step") {
        return [
          {
            kind: "step",
            key: stepRowKey({ ...run, seq: step.seq }),
            label: label ?? stepLabel(step.stepId, step),
            runId: run.runId,
            step,
            kept,
            ...position,
          },
        ];
      }
      const session = task.sessions.find(({ id }) => id === target.sessionId);
      return session === undefined
        ? []
        : [
            {
              kind: "session",
              key: sessionRowKey(task.id, session.id),
              level: 3,
              label: stepLabel(session.title, step),
              session,
              ...position,
            },
          ];
    }),
  ];
}
