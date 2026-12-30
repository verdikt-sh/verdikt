import { createLazyFileRoute } from "@tanstack/react-router";

import { CommonSecretsContainer } from "~/features/settings/common-secrets.container";

export const Route = createLazyFileRoute("/settings/common/secrets")({
  component: CommonSecretsContainer,
});
