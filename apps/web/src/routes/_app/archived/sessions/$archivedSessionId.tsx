import { createFileRoute } from "@tanstack/react-router";

import { sessionConversationQuery } from "~/lib/archived-queries";
import { archivedQuery } from "~/lib/host-queries";

export const Route = createFileRoute(
  "/_app/archived/sessions/$archivedSessionId",
)({
  loader: ({ context, params }) => {
    void context.queryClient.query(archivedQuery()).catch(() => null);
    void context.queryClient
      .query(sessionConversationQuery(params.archivedSessionId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
