import type { SyncStatus } from "@repo/sdk";

type ShownSyncStatus = Exclude<SyncStatus["state"], "solo"> | "live-off";

export const SYNC_STATUS_LABELS: Record<ShownSyncStatus, string> = {
  uploading: "Uploading",
  syncing: "Syncing",
  synced: "Synced",
  offline: "Offline",
  paused: "Sync paused",
  "live-off": "Live updates off",
};
