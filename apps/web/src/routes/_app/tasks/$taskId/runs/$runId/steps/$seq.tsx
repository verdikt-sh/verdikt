import { createFileRoute } from "@tanstack/react-router";

import { flowRunStepQuery, stepScriptRunQuery } from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";

export const Route = createFileRoute(
  "/_app/tasks/$taskId/runs/$runId/steps/$seq",
)({
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
  loader: ({ context, params }) => {
    const seq = Number(params.seq);
    void context.queryClient
      .query(flowRunStepQuery(params.runId, seq))
      .catch(() => null);
    void context.queryClient
      .query(stepScriptRunQuery(params.runId, seq))
      .catch(() => null);
  },
});
