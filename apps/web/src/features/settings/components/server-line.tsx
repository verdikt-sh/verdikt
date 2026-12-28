import type { ServerConnection } from "@repo/sdk";
import { RotateCw } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import type { OrganizationSync } from "~/features/settings/lib/organization-sync";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { formatChangesWaiting } from "~/lib/sync-counts";
import { SYNC_STATUS_LABELS } from "~/lib/sync-status-labels";

type ServerLineProps = {
  server: ServerConnection["server"];
  unreachable: boolean;
  retrying: boolean;
  paused: boolean;
  sync: OrganizationSync;
  live: boolean;
  onRetry: () => void;
};

type ServerState =
  | "unreachable"
  | "paused"
  | "uploading"
  | "live-off"
  | "connected";

const LIVE_OFF_NOTE =
  "Your team’s changes still arrive, about every two minutes, until live updates are back.";

const STATE_LABELS: Record<ServerState, string> = {
  unreachable: "Unreachable",
  paused: SYNC_STATUS_LABELS.paused,
  uploading: SYNC_STATUS_LABELS.uploading,
  "live-off": SYNC_STATUS_LABELS["live-off"],
  connected: "Connected",
};

const STATE_DOTS: Record<ServerState, string> = {
  unreachable: "bg-warning",
  paused: "bg-warning",
  uploading: "bg-success",
  "live-off": "bg-warning",
  connected: "bg-success",
};

function stateOf({
  unreachable,
  paused,
  sync,
  live,
}: Pick<
  ServerLineProps,
  "unreachable" | "paused" | "sync" | "live"
>): ServerState {
  if (unreachable) {
    return "unreachable";
  }
  if (paused) {
    return "paused";
  }
  if (sync.uploading) {
    return "uploading";
  }
  return live ? "connected" : "live-off";
}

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

function pausedNote(waiting: number): string {
  const differ = "The versions differ: see the banner above.";
  const waits = changesWait(waiting, "once they match");
  return waits === null ? differ : `${differ} ${waits}`;
}

function OfflineNote({ sync }: { sync: OrganizationSync }) {
  const now = useNow();
  const said = [
    lastSynced(sync.lastSyncedAt, now),
    changesWait(sync.waiting, "when it answers"),
  ].filter((part) => part !== null);
  return said.length === 0 ? null : (
    <span className="block">{said.join(" · ")}</span>
  );
}

export function ServerLine({
  server,
  unreachable,
  retrying,
  paused,
  sync,
  live,
  onRetry,
}: ServerLineProps) {
  const state = stateOf({ unreachable, paused, sync, live });
  return (
    <SettingLine
      title="Server"
      detail={
        <>
          <span className="font-mono text-command break-all">
            {server.origin}
          </span>
          {paused && (
            <span className="block">
              {pausedNote(unreachable ? 0 : sync.waiting)}
            </span>
          )}
          {unreachable && <OfflineNote sync={sync} />}
          {state === "live-off" && (
            <span className="block">{LIVE_OFF_NOTE}</span>
          )}
        </>
      }
    >
      <span
        data-server={state}
        className="flex items-center gap-2 text-item-detail-muted"
      >
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-full", STATE_DOTS[state])}
        />
        {STATE_LABELS[state]}
      </span>
      {unreachable && (
        <Button
          variant="outline"
          size="sm"
          disabled={retrying}
          onClick={onRetry}
        >
          <RotateCw aria-hidden="true" />
          Retry
        </Button>
      )}
    </SettingLine>
  );
}
