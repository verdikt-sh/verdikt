import type { FlowRun } from "@repo/sdk";

import { useFlowRunAt, useTaskRuns } from "~/api/flow.queries";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { retryOffered } from "~/lib/run-control";

export function EndedSubFlowBanner({
  taskId,
  parent,
}: {
  taskId: string;
  parent: NonNullable<FlowRun["parent"]>;
}) {
  const latest = useTaskRuns([taskId])
    .find(({ runId }) => runId === parent.runId)
    ?.steps.at(-1)?.seq;
  const { run } = useFlowRunAt({
    kind: "step",
    runId: parent.runId,
    seq: latest ?? parent.seq,
  });
  return run !== null &&
    run.stepIndex === parent.stepIndex &&
    (run.paused || retryOffered(run)) ? (
    <HeldStepBanner taskId={taskId} run={run} />
  ) : null;
}
