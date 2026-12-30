import { useNavigate } from "@tanstack/react-router";

import { useServer } from "~/api/server.queries";
import { useLeaving } from "~/api/sync.mutations";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ExportButton } from "~/components/export-button";
import { AccessLinkContainer } from "~/features/settings/access-link.container";
import { OrganisationList } from "~/features/settings/components/organisation-list";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { ConnectContainer } from "~/features/settings/connect.container";
import { useExport } from "~/hooks/use-export";
import { organisationLink } from "~/lib/settings-section";

export function OrganizationsContainer() {
  const organisations = useServer().data?.connections ?? [];
  const leaving = useLeaving();
  const work = useExport();
  const navigate = useNavigate();
  const connected = organisations.length > 0;
  return (
    <Page>
      <PageHeader
        title="Organizations"
        description={
          connected
            ? "Open an organization to manage it. Personal tasks stay on this device."
            : "Share documents and comments with your team. Verdikt works without it."
        }
      />
      {connected && (
        <OrganisationList organisations={organisations} leaving={leaving} />
      )}
      <ConnectContainer
        onConnected={(orgId) => {
          void navigate(organisationLink(orgId));
        }}
      />
      <AccessLinkContainer />
      {!connected && (
        <SettingGroup title="Until then">
          <SettingLine
            title="The only copy of your work is on this device"
            detail="Export it from time to time."
          >
            <ExportButton pending={work.pending} onExport={work.run} />
          </SettingLine>
        </SettingGroup>
      )}
    </Page>
  );
}
