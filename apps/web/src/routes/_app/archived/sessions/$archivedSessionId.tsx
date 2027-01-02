import { createFileRoute } from "@tanstack/react-router";

import { sessionConversationQuery } from "~/lib/archived-queries";
import { archivedQuery, serverQuery } from "~/lib/host-queries";

export const Route = createFileRoute(
  "/_app/archived/sessions/$archivedSessionId",
)({
  loader: ({ context, params }) => {
    void context.queryClient
      .query({ ...serverQuery(), staleTime: Infinity })
      .then(({ shown }) => context.queryClient.query(archivedQuery(shown)))
      .catch(() => null);
    void context.queryClient
      .query(sessionConversationQuery(params.archivedSessionId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
