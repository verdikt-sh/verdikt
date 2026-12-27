import { createLazyFileRoute } from "@tanstack/react-router";

import { AutomationsListContainer } from "~/features/automations/automations-list.container";

export const Route = createLazyFileRoute("/_app/automations/")({
  component: AutomationsListContainer,
});
