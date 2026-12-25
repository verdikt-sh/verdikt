import { createFileRoute } from "@tanstack/react-router";

import {
  flowRunStepQuery,
  leftConflictQuery,
  stepScriptRunQuery,
} from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";
import { validateStepSearch } from "~/lib/step-link";

export const Route = createFileRoute(
  "/_app/tasks/$taskId/runs/$runId/steps/$seq",
)({
  validateSearch: validateStepSearch,
  loaderDeps: ({ search }) => ({ attempt: search.attempt ?? null }),
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
  loader: ({ context, params, deps }) => {
    const seq = Number(params.seq);
    void context.queryClient
      .query(leftConflictQuery(params.taskId))
      .catch(() => null);
    void context.queryClient
      .query(flowRunStepQuery(params.runId, seq))
      .catch(() => null);
    void context.queryClient
      .query(stepScriptRunQuery({ runId: params.runId, seq, ...deps }))
      .catch(() => null);
  },
});
