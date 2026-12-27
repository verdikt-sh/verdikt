import { createLazyFileRoute } from "@tanstack/react-router";

import { AutomationRunContainer } from "~/features/automations/automation-run.container";

export const Route = createLazyFileRoute(
  "/_app/automations/$automationId_/runs/$occurrenceId",
)({
  component: AutomationRunContainer,
});
