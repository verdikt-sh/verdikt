import { createLazyFileRoute } from "@tanstack/react-router";

import { OrganizationSecretsContainer } from "~/features/settings/organization-secrets.container";

export const Route = createLazyFileRoute(
  "/settings/organizations/$orgId/secrets",
)({
  component: OrganizationSecretsRoute,
});

function OrganizationSecretsRoute() {
  const { orgId } = Route.useParams();
  return <OrganizationSecretsContainer key={orgId} orgId={orgId} />;
}
