import { createLazyFileRoute } from "@tanstack/react-router";

import { NewAutomationContainer } from "~/features/automations/new-automation.container";

export const Route = createLazyFileRoute("/_app/automations/new")({
  component: NewAutomationContainer,
});
