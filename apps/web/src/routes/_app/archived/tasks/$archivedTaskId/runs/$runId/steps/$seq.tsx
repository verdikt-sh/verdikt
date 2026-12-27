import { createFileRoute } from "@tanstack/react-router";

import { archivedTaskQuery } from "~/lib/archived-queries";
import { validateStepSearch } from "~/lib/step-link";

export const Route = createFileRoute(
  "/_app/archived/tasks/$archivedTaskId/runs/$runId/steps/$seq",
)({
  validateSearch: validateStepSearch,
  loader: ({ context, params }) => {
    void context.queryClient
      .query(archivedTaskQuery(params.archivedTaskId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
