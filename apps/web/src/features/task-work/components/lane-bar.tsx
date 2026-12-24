import { GitBranch } from "lucide-react";

import { useStepsOfRun } from "~/api/flow.queries";
import { laneAt } from "~/lib/lanes";
import { messageText } from "~/lib/message-text";

type LaneBarProps = { runId: string; seq: number };

export function LaneBar({ runId, seq }: LaneBarProps) {
  const { steps } = useStepsOfRun(runId);
  const lane = laneAt(steps, seq);
  if (lane === null) {
    return null;
  }
  return (
    <section
      aria-label="Lane worktree"
      className="flex h-header-row shrink-0 items-center gap-2 border-b px-4 text-note-muted"
    >
      <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
      {lane.worktree === null ? (
        <span>
          {messageText(
            lane.ended
              ? "FLOW_STEP.LANE_WORKTREE_REMOVED"
              : "FLOW_STEP.LANE_WORKTREE_MAKING",
          )}
        </span>
      ) : (
        <>
          <span className="min-w-0 truncate font-mono">{lane.worktree}</span>
          {lane.port !== null && (
            <span className="shrink-0 font-mono">
              {`VERDIKT_PORT=${String(lane.port)}`}
            </span>
          )}
        </>
      )}
    </section>
  );
}
