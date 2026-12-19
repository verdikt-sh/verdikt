import type { Task, TaskRun } from "@repo/sdk";

import {
  rowKeysOf,
  runRowKey,
  sessionRowKey,
  stepRowKey,
} from "~/features/sidebar/lib/row-keys";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import { statusLook } from "~/lib/run-status";
import { stepLabel } from "~/lib/step-runs";

export type RunsShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  runs: readonly TaskRun[];
  open: string | null;
};

export function runIsOn(run: TaskRun): boolean {
  return !statusLook(run.status).over;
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
    expanded,
    setSize: place.setSize,
    posInSet: place.posInSet,
  };
  if (!expanded) return [row];
  const setSize = run.steps.length;
  return [
    row,
    ...run.steps.flatMap((step, index): TreeRow[] => {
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
            label: stepLabel(step.stepId, step),
            runId: run.runId,
            step,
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
