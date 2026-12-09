import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import { GetSyncAnnouncementQuery } from "@repo/core/modules/sync/queries/get-sync-announcement/get-sync-announcement.query";
import type { GetSyncAnnouncementResponseDto } from "@repo/core/modules/sync/queries/get-sync-announcement/get-sync-announcement.response.dto";
import { GetSyncStatusQuery } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.query";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import type {
  DisconnectInput,
  SyncAnnouncement,
  SyncDone,
  SyncStatusSnapshot,
  WakeSyncInput,
} from "@repo/sdk";

export function toGetSyncStatusQuery(): GetSyncStatusQuery {
  return new GetSyncStatusQuery();
}

export function toSyncStatusSnapshot({
  status,
  pulled,
  next,
}: GetSyncStatusResponseDto): SyncStatusSnapshot {
  return { status, pulled, next };
}

export function toGetSyncAnnouncementQuery(): GetSyncAnnouncementQuery {
  return new GetSyncAnnouncementQuery();
}

export function toSyncAnnouncement({
  tasks,
  documents,
  comments,
}: GetSyncAnnouncementResponseDto): SyncAnnouncement {
  return { tasks, documents, comments };
}

export function toDisconnectCommand(input: DisconnectInput): DisconnectCommand {
  return new DisconnectCommand({ orgId: input.orgId });
}

export function toWakeSyncCommand(input: WakeSyncInput): WakeSyncCommand {
  return new WakeSyncCommand({ orgId: input.orgId });
}

export function toSyncDone(_done: void): SyncDone {
  return null;
}
