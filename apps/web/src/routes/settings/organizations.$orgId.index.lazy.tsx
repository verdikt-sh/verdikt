import { createLazyFileRoute } from "@tanstack/react-router";

import { NotSentLineContainer } from "~/features/settings/not-sent-line.container";
import { OrganizationContainer } from "~/features/settings/organization.container";
import { RestoredCardContainer } from "~/features/settings/restored-card.container";
import { UploadCardContainer } from "~/features/settings/upload-card.container";

export const Route = createLazyFileRoute("/settings/organizations/$orgId/")({
  component: OrganizationRoute,
});

function OrganizationRoute() {
  const { orgId } = Route.useParams();
  return (
    <OrganizationContainer
      key={orgId}
      orgId={orgId}
      uploadWhenShown={
        <>
          <UploadCardContainer />
          <RestoredCardContainer />
        </>
      }
      notSentWhenShown={<NotSentLineContainer />}
    />
  );
}
