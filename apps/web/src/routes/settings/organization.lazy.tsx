import { createLazyFileRoute } from "@tanstack/react-router";

import { NotSentLineContainer } from "~/features/settings/not-sent-line.container";
import { OrganizationContainer } from "~/features/settings/organization.container";
import { UploadCardContainer } from "~/features/settings/upload-card.container";

export const Route = createLazyFileRoute("/settings/organization")({
  component: OrganizationRoute,
});

function OrganizationRoute() {
  return (
    <OrganizationContainer
      upload={<UploadCardContainer />}
      notSent={<NotSentLineContainer />}
    />
  );
}
