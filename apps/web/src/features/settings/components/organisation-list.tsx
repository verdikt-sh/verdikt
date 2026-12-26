import type { ServerConnection } from "@repo/sdk";

import { OrganisationTile } from "~/components/organisation-tile";
import { Button } from "~/components/ui/button";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";

type OrganisationListProps = {
  organisations: readonly ServerConnection[];
  leaving: ReadonlySet<string>;
  onOpen: (orgId: string) => void;
};

export function OrganisationList({
  organisations,
  leaving,
  onOpen,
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
              <Button
                variant="outline"
                size="sm"
                aria-label={`Open ${organisation.name}`}
                disabled={leaving.has(orgId)}
                onClick={() => {
                  onOpen(orgId);
                }}
              >
                Open
              </Button>
            </SettingLine>
          </li>
        ))}
      </ul>
    </SettingGroup>
  );
}
