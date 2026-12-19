import { createLazyFileRoute } from "@tanstack/react-router";

import { SecretsContainer } from "~/features/settings/secrets.container";

export const Route = createLazyFileRoute("/settings/secrets")({
  component: SecretsContainer,
});
