import { createFileRoute } from "@tanstack/react-router";

import { archivedTaskQuery } from "~/lib/archived-queries";
import { taskRunsQuery } from "~/lib/host-queries";

export const Route = createFileRoute("/_app/archived/tasks/$archivedTaskId/")({
  loader: ({ context, params }) => {
    void context.queryClient
      .query(archivedTaskQuery(params.archivedTaskId))
      .catch(() => null);
    void context.queryClient
      .query(taskRunsQuery([params.archivedTaskId]))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
