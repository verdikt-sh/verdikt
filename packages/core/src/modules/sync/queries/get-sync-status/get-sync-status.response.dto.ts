import type {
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
  pulled: number;
  next: number;
}
