import type {
  SyncRestored,
  SyncStatus,
  SyncUnsent,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";

export interface GetSyncStatusResponseDto {
  status: SyncStatus;
  unsent: SyncUnsent;
  live: boolean;
  restored: SyncRestored | null;
  pulled: number;
  next: number;
}
