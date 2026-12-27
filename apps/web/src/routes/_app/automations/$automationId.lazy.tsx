import { createLazyFileRoute } from "@tanstack/react-router";

import { AutomationHistoryContainer } from "~/features/automations/automation-history.container";

export const Route = createLazyFileRoute("/_app/automations/$automationId")({
  component: AutomationHistoryContainer,
});
