import type { ServerConnection } from "@repo/sdk";
import { Check, CloudOff, RotateCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { OrganisationTile } from "~/components/organisation-tile";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { SettingsRow } from "~/features/settings/components/settings-row";
import type { OrganizationSync } from "~/features/settings/lib/organization-sync";
import { ROLE_LABELS } from "~/features/settings/lib/role-labels";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { formatChangesWaiting } from "~/lib/sync-counts";
import { SYNC_STATUS_LABELS } from "~/lib/sync-status-labels";

type OrganizationCardProps = {
  connection: ServerConnection;
  unreachable: boolean;
  retrying: boolean;
  paused: boolean;
  sync: OrganizationSync;
  onRetry: () => void;
  renderName: (name: string) => ReactNode;
};

function changesWait(waiting: number, until: string): string | null {
  return waiting === 0 ? null : formatChangesWaiting(waiting, until);
}

function lastSynced(at: string | null, now: Date): string | null {
  if (at === null) {
    return null;
  }
  const age = formatAge(new Date(at), now);
  return /^\d/.test(age)
    ? `Last synced ${age} ago`
    : `Last synced ${age.toLocaleLowerCase("en")}`;
}

function joined(...parts: (string | null)[]): string | null {
  const said = parts.filter((part) => part !== null);
  return said.length === 0 ? null : said.join(" · ");
}

function OfflineNote({ sync }: { sync: OrganizationSync }) {
  const now = useNow();
  const note = joined(
    lastSynced(sync.lastSyncedAt, now),
    changesWait(sync.waiting, "when it answers"),
  );
  return note === null ? null : <span className="block">{note}</span>;
}

export function OrganizationCard({
  connection,
  unreachable,
  retrying,
  paused,
  sync,
  onRetry,
  renderName,
}: OrganizationCardProps) {
  const { organisation, server, account } = connection;
  const pausedWait = changesWait(sync.waiting, "once they match");
  const pausedNote =
    pausedWait === null
      ? "The versions differ: see the banner above."
      : `The versions differ: see the banner above. ${pausedWait}`;
  return (
    <Card size="list" role="group" aria-label="Organization">
      <SettingsRow title="Organization">
        <span className="flex shrink-0 items-center gap-2 text-body leading-compact">
          <OrganisationTile name={organisation.name} />
          {organisation.name}
        </span>
      </SettingsRow>
      <SettingsRow
        title="Server"
        description={
          <>
            <span className="font-mono text-command">{server.origin}</span>
            {paused && <span className="block">{pausedNote}</span>}
            {unreachable && <OfflineNote sync={sync} />}
          </>
        }
      >
        {unreachable && (
          <span className="flex shrink-0 items-center gap-2">
            <span
              data-server="unreachable"
              className="flex items-center gap-1.5 text-row text-warning"
            >
              <CloudOff aria-hidden="true" className="size-3.5" />
              Unreachable
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={retrying}
              onClick={onRetry}
            >
              <RotateCw aria-hidden="true" />
              Retry
            </Button>
          </span>
        )}
        {paused && !unreachable && (
          <span
            data-server="paused"
            className="flex shrink-0 items-center gap-1.5 text-row text-warning"
          >
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            {SYNC_STATUS_LABELS.paused}
          </span>
        )}
        {!paused && !unreachable && sync.uploading && (
          <span
            data-server="uploading"
            className="flex shrink-0 items-center gap-1.5 text-row-muted"
          >
            <UploadingSpinner className="size-3.5" />
            {SYNC_STATUS_LABELS.uploading}
          </span>
        )}
        {!paused && !unreachable && !sync.uploading && (
          <span
            data-server="connected"
            className="flex shrink-0 items-center gap-1.5 text-row text-success"
          >
            <Check aria-hidden="true" className="size-3.5" />
            Connected
          </span>
        )}
      </SettingsRow>
      <SettingsRow title="Account" description={account.email}>
        <span className="shrink-0 text-item-detail-muted">
          {ROLE_LABELS[account.role]}
        </span>
      </SettingsRow>
      {account.name !== null && (
        <SettingsRow
          title="Your name"
          description="Your team sees it on your comments."
        >
          {renderName(account.name)}
        </SettingsRow>
      )}
    </Card>
  );
}
