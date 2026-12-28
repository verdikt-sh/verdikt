import type { SyncStatus } from "@repo/sdk";

type ShownSyncState = Exclude<SyncStatus["state"], "solo"> | "live-off";

export const SYNC_STATUS_LABELS: Record<ShownSyncState, string> = {
  uploading: "Uploading",
  syncing: "Syncing",
  synced: "Synced",
  offline: "Offline",
  paused: "Sync paused",
  "live-off": "Live updates off",
};
