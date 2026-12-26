import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";

import { Page, PageHeader } from "~/components/app-shell/page";
import { AccessLinkContainer } from "~/features/settings/access-link.container";
import { ConnectContainer } from "~/features/settings/connect.container";

export const Route = createLazyFileRoute("/settings/organization_/connect")({
  component: JoinAnotherRoute,
});

function JoinAnotherRoute() {
  const navigate = useNavigate();
  return (
    <Page>
      <PageHeader
        title="Join another organization"
        description="Your tasks stay where they are. Move a Personal task into an organization to share it there."
      />
      <ConnectContainer
        onConnected={() => {
          void navigate({ to: "/" });
        }}
      />
      <AccessLinkContainer />
    </Page>
  );
}
