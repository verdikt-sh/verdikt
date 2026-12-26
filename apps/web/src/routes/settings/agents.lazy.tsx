import { createLazyFileRoute } from "@tanstack/react-router";

import { AgentsContainer } from "~/features/settings/agents.container";

export const Route = createLazyFileRoute("/settings/agents")({
  component: AgentsContainer,
});
