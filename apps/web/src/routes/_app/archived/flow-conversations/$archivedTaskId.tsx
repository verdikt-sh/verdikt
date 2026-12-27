import { createFileRoute } from "@tanstack/react-router";

import { archivedTaskQuery } from "~/lib/archived-queries";

export const Route = createFileRoute(
  "/_app/archived/flow-conversations/$archivedTaskId",
)({
  loader: ({ context, params }) => {
    void context.queryClient
      .query(archivedTaskQuery(params.archivedTaskId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
