import { createFileRoute } from "@tanstack/react-router";

import {
  archivedTaskQuery,
  sessionConversationQuery,
} from "~/lib/archived-queries";

export const Route = createFileRoute(
  "/_app/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
)({
  loader: ({ context, params }) => {
    void context.queryClient
      .query(archivedTaskQuery(params.archivedTaskId))
      .catch(() => null);
    void context.queryClient
      .query(sessionConversationQuery(params.archivedSessionId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
