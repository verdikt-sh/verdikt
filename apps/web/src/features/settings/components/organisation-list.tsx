import type { ServerConnection } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { OrganisationTile } from "~/components/organisation-tile";
import { Button } from "~/components/ui/button";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { organisationLink } from "~/lib/settings-section";

type OrganisationListProps = {
  organisations: readonly ServerConnection[];
  leaving: ReadonlySet<string>;
};

export function OrganisationList({
  organisations,
  leaving,
}: OrganisationListProps) {
  return (
    <SettingGroup title="Your organizations">
      <ul className="divide-y divide-border/60">
        {organisations.map(({ orgId, organisation, server }) => (
          <li key={orgId}>
            <SettingLine
              title={
                <span className="flex items-center gap-2">
                  <OrganisationTile name={organisation.name} />
                  <span className="truncate">{organisation.name}</span>
                  <span className="truncate text-item-detail-muted">
                    {leaving.has(orgId) ? "Leaving…" : server.host}
                  </span>
                </span>
              }
            >
              {leaving.has(orgId) ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Open ${organisation.name}`}
                  disabled
                >
                  Open
                </Button>
              ) : (
                <Button asChild variant="outline" size="sm">
                  <Link
                    {...organisationLink(orgId)}
                    aria-label={`Open ${organisation.name}`}
                  >
                    Open
                  </Link>
                </Button>
              )}
            </SettingLine>
          </li>
        ))}
      </ul>
    </SettingGroup>
  );
}
