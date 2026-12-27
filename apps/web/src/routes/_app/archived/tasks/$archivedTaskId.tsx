import { createFileRoute } from "@tanstack/react-router";

import {
  archivedOriginMiddlewares,
  validateArchivedOrigin,
} from "~/lib/archived-origin";
import { runOfTaskQuery } from "~/lib/automation-queries";

export const Route = createFileRoute("/_app/archived/tasks/$archivedTaskId")({
  validateSearch: validateArchivedOrigin,
  search: { middlewares: archivedOriginMiddlewares },
  loader: ({ context, params }) => {
    void context.queryClient
      .query(runOfTaskQuery(params.archivedTaskId))
      .catch(() => null);
  },
});
