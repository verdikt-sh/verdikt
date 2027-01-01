import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import {
  type SignedOutOrganisation,
  useSignedOutOrganisation,
} from "~/api/server.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { AccessLinkContainer } from "~/features/settings/access-link.container";
import { ConnectContainer } from "~/features/settings/connect.container";

const JOIN_ANOTHER = {
  title: "Join another organization",
  description:
    "Your tasks stay where they are. Move a Personal task into an organization to share it there.",
};

export const Route = createLazyFileRoute("/settings/organization_/connect")({
  component: ConnectRoute,
});

function ConnectRoute() {
  const { to = null } = Route.useSearch();
  const signedOut = useSignedOutOrganisation(to);
  return signedOut === "waiting" ? null : (
    <ConnectPage key={to} signedOut={signedOut} />
  );
}

function ConnectPage({
  signedOut,
}: {
  signedOut: SignedOutOrganisation | null;
}) {
  const navigate = useNavigate();
  const [again, setAgain] = useState(signedOut);
  if (again === null && signedOut !== null) {
    setAgain(signedOut);
  }
  const { title, description } =
    again === null
      ? JOIN_ANOTHER
      : {
          title: `Sign in to ${again.name}`,
          description:
            "You can read again what is only on its server once you are signed in.",
        };
  return (
    <Page>
      <PageHeader title={title} description={description} />
      <ConnectContainer
        key={again?.origin}
        server={again?.origin}
        onConnected={() => {
          void navigate({ to: "/" });
        }}
      />
      {again === null ? <AccessLinkContainer /> : null}
    </Page>
  );
}
