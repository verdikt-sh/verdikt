import { createFileRoute } from "@tanstack/react-router";

import { automationQuery, automationRunsQuery } from "~/lib/automation-queries";

export const Route = createFileRoute("/_app/automations/$automationId")({
  loader: ({ context, params: { automationId } }) => {
    void context.queryClient
      .query(automationQuery(automationId))
      .catch(() => null);
    void context.queryClient
      .infiniteQuery(automationRunsQuery(automationId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
