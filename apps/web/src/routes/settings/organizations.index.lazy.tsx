import { createLazyFileRoute } from "@tanstack/react-router";

import { OrganizationsContainer } from "~/features/settings/organizations.container";

export const Route = createLazyFileRoute("/settings/organizations/")({
  component: OrganizationsContainer,
});
