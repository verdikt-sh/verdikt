import type { TaskRun } from "@repo/sdk";

import {
  automationRowKey,
  heldRowKey,
  occurrenceRowKey,
  phaseRowKey,
  runRowHolding,
  sessionRowKey,
  stepRowHolding,
  stepRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import type { TreeMove } from "~/features/sidebar/lib/tree-moves";
import { taskIsOpen } from "~/features/sidebar/lib/tree-rows";
import { variantsRowHolding } from "~/features/sidebar/lib/variant-rows";

export type OpenPlace = {
  taskId: string | null;
  sessionId: string | null;
  phase: number | null;
  step: { runId: string; seq: number } | null;
  newSession: boolean;
  automation: { id: string; occurrenceId: string | null } | null;
};

export function openRowOf({
  taskId,
  sessionId,
  phase,
  step,
  newSession,
  automation,
}: OpenPlace): string | null {
  if (taskId === null) {
    return automation === null
      ? null
      : automation.occurrenceId === null
        ? automationRowKey(automation.id)
        : occurrenceRowKey({ id: automation.occurrenceId, task: null });
  }
  if (sessionId !== null && phase !== null) {
    return phaseRowKey({ taskId, sessionId, index: phase });
  }
  if (sessionId !== null) return sessionRowKey(taskId, sessionId);
  if (step !== null) return stepRowKey({ taskId, ...step });
  return newSession ? null : taskRowKey(taskId);
}

function taskToUnfoldOf({ taskId, sessionId, step, newSession }: OpenPlace) {
  return taskId !== null && (sessionId !== null || step !== null || newSession)
    ? taskRowKey(taskId)
    : null;
}

export function selectionOf(place: OpenPlace): TreeMove {
  return {
    selected: openRowOf(place),
    expand: taskToUnfoldOf(place),
    collapse: null,
  };
}

export function reselectionOf(
  place: OpenPlace,
  shown: {
    expanded: ReadonlySet<string>;
    folded: ReadonlySet<string>;
    runs: readonly TaskRun[];
  },
): TreeMove {
  const openRow = openRowOf(place);
  const task = taskToUnfoldOf(place);
  const run = runRowHolding(shown.runs, openRow);
  const step = stepRowHolding(shown.runs, openRow);
  const variants = variantsRowHolding(shown.runs, openRow);
  const holder = openRow === null ? null : heldRowKey(openRow);
  const selected =
    openRow !== null &&
    task !== null &&
    place.taskId !== null &&
    !taskIsOpen(place.taskId, shown)
      ? task
      : run !== null && shown.folded.has(run)
        ? run
        : step !== null && shown.folded.has(step)
          ? step
          : variants !== null && shown.folded.has(variants)
            ? variants
            : holder !== null && shown.folded.has(holder)
              ? holder
              : openRow;
  return { selected, expand: null, collapse: null };
}
