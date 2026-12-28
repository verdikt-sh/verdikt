import type {
  SyncRestored,
  SyncStatus,
  SyncUnsent,
  UnsentElsewhere,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";

export interface GetSyncStatusResponseDto {
  orgId: string | null;
  status: SyncStatus;
  unsent: SyncUnsent;
  unsentElsewhere: UnsentElsewhere[];
  live: boolean;
  restored: SyncRestored | null;
  pulled: number;
  next: number;
}
