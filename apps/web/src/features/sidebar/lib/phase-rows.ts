import type { WorkflowPhase } from "@repo/sdk";

import {
  type PhaseRowKey,
  phaseRowKey,
  type SessionRowKey,
} from "~/features/sidebar/lib/row-keys";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import type { WorkflowStepShown } from "~/lib/workflow-status";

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
