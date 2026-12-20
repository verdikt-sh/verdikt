import type { Task, TaskRun, TaskRunStep } from "@repo/sdk";

import {
  rowKeysOf,
  runRowKey,
  sessionRowKey,
  stepRowKey,
} from "~/features/sidebar/lib/row-keys";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { STEP } from "~/lib/flow-node";
import { formatCounted } from "~/lib/format";
import { runNumberLabel } from "~/lib/run-again";
import { statusLook } from "~/lib/run-status";
import { stepLabel } from "~/lib/step-runs";

export type RunsShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  runs: readonly TaskRun[];
  open: string | null;
};

type RunLine = { step: TaskRunStep; label: string | null; kept: boolean };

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
      const position = {
        parent: key,
        taskId: task.id,
        taskOff: place.off,
        setSize,
        posInSet: index + 1,
      };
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
