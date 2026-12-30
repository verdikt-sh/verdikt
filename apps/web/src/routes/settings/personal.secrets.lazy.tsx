import { createLazyFileRoute } from "@tanstack/react-router";

import { PersonalSecretsContainer } from "~/features/settings/personal-secrets.container";

export const Route = createLazyFileRoute("/settings/personal/secrets")({
  component: PersonalSecretsContainer,
});
