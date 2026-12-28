import type { SyncStatus } from "@repo/sdk";

import { waitingHere } from "~/lib/sync-counts";

export type OrganizationSync = {
  uploading: boolean;
  waiting: number;
  lastSyncedAt: string | null;
};

export const NOT_SYNCING: OrganizationSync = {
  uploading: false,
  waiting: 0,
  lastSyncedAt: null,
};

export function organizationSync(status: SyncStatus): OrganizationSync {
  return {
    uploading: status.state === "uploading",
    waiting: waitingHere(status),
    lastSyncedAt: status.state === "offline" ? status.lastSyncedAt : null,
  };
}
