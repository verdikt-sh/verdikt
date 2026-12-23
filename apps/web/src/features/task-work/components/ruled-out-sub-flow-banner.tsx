import type { FlowRun } from "@repo/sdk";

import { useFlowRunAt } from "~/api/flow.queries";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { retryOffered } from "~/lib/run-control";

export function RuledOutSubFlowBanner({
  taskId,
  parent,
}: {
  taskId: string;
  parent: NonNullable<FlowRun["parent"]>;
}) {
  const { run } = useFlowRunAt({
    kind: "step",
    runId: parent.runId,
    seq: parent.seq,
  });
  return run !== null && retryOffered(run) ? (
    <HeldStepBanner taskId={taskId} run={run} />
  ) : null;
}
