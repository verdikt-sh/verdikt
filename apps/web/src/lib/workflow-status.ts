import type { SessionStatus, WorkflowStatus } from "@repo/sdk";

import { formatCount } from "~/lib/format";

type WorkflowStatusLook = { glyph: SessionStatus; label: string };

export type PhaseShown = { title: string; index: number; count: number };

export type WorkflowStepShown = {
  runId: string;
  seq: number;
  running: boolean;
};

export const WORKFLOW_STATUS_LOOK: Record<WorkflowStatus, WorkflowStatusLook> =
  {
    running: { glyph: "working", label: "running" },
    stopped: { glyph: "failed", label: "stopped" },
    done: { glyph: "idle", label: "done" },
  };

export function phasePlace({
  index,
  count,
}: {
  index: number;
  count: number;
}): string {
  return `${formatCount(index + 1)} of ${formatCount(count)}`;
}
