import { createFileRoute } from "@tanstack/react-router";

import { leftConflictQuery } from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";
import { validateStepSearch } from "~/lib/step-link";
import { readStepPage } from "~/lib/step-page";

export const Route = createFileRoute(
  "/_app/tasks/$taskId/runs/$runId/steps/$seq",
)({
  validateSearch: validateStepSearch,
  loaderDeps: ({ search }) => ({ attempt: search.attempt ?? null }),
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
  loader: ({ context, params, deps }) => {
    void context.queryClient
      .query(leftConflictQuery(params.taskId))
      .catch(() => null);
    void readStepPage(context.queryClient, {
      ...params,
      ...deps,
      seq: Number(params.seq),
    });
  },
});
