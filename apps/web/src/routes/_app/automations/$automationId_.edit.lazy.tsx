import { createLazyFileRoute } from "@tanstack/react-router";

import { EditAutomationContainer } from "~/features/automations/edit-automation.container";

export const Route = createLazyFileRoute(
  "/_app/automations/$automationId_/edit",
)({
  component: EditAutomationContainer,
});
