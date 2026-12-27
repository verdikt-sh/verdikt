import { createFileRoute } from "@tanstack/react-router";

import { automationQuery, automationRunQuery } from "~/lib/automation-queries";

export const Route = createFileRoute(
  "/_app/automations/$automationId_/runs/$occurrenceId",
)({
  loader: ({ context, params: { automationId, occurrenceId } }) => {
    void context.queryClient
      .query(automationRunQuery(occurrenceId))
      .catch(() => null);
    void context.queryClient
      .query(automationQuery(automationId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
