import type { ServerConnection } from "@repo/sdk";

import { PageSection } from "~/components/app-shell/page";
import { OrganisationTile } from "~/components/organisation-tile";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";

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
    <PageSection title="Your organizations">
      <Card size="list">
        <ul className="divide-y divide-border">
          {organisations.map(({ orgId, organisation, server }) => (
            <li
              key={orgId}
              className="flex min-h-12 items-center gap-3 px-4 py-2.5"
            >
              <OrganisationTile name={organisation.name} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-item-title">
                  {organisation.name}
                </div>
                <div className="truncate text-item-detail-muted">
                  {leaving.has(orgId) ? "Leaving…" : server.host}
                </div>
              </div>
              <Button
                variant="outline"
                aria-label={`Open ${organisation.name}`}
                disabled={leaving.has(orgId)}
                onClick={() => {
                  onOpen(orgId);
                }}
              >
                Open
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </PageSection>
  );
}
