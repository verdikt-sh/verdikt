import { createLazyFileRoute } from "@tanstack/react-router";

import { OrganizationContainer } from "~/features/settings/organization.container";
import { SetUpContainer } from "~/features/settings/set-up.container";
import { UploadCardContainer } from "~/features/settings/upload-card.container";

export const Route = createLazyFileRoute("/settings/organization")({
  component: OrganizationRoute,
});

function OrganizationRoute() {
  return (
    <OrganizationContainer
      upload={<UploadCardContainer />}
      setUp={<SetUpContainer />}
    />
  );
}
