import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { DismissUnsentCommand } from "@repo/core/modules/sync/commands/dismiss-unsent/dismiss-unsent.command";
import { RetryUnsentCommand } from "@repo/core/modules/sync/commands/retry-unsent/retry-unsent.command";
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import { GetSyncAnnouncementQuery } from "@repo/core/modules/sync/queries/get-sync-announcement/get-sync-announcement.query";
import type { GetSyncAnnouncementResponseDto } from "@repo/core/modules/sync/queries/get-sync-announcement/get-sync-announcement.response.dto";
import { GetSyncStatusQuery } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.query";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import { GetUnsentTextQuery } from "@repo/core/modules/sync/queries/get-unsent-text/get-unsent-text.query";
import { ListUnsentQuery } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.query";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import type {
  DisconnectInput,
  DismissUnsentInput,
  ListUnsentInput,
  RetryUnsentInput,
  SyncAnnouncement,
  SyncDone,
  SyncStatusSnapshot,
  UnsentItem,
  UnsentList,
  UnsentText,
  UnsentTextInput,
  WakeSyncInput,
} from "@repo/sdk";

export function toGetSyncStatusQuery(): GetSyncStatusQuery {
  return new GetSyncStatusQuery();
}

export function toSyncStatusSnapshot({
  orgId,
  status,
  unsent,
  unsentElsewhere,
  live,
  restored,
  pulled,
  next,
}: GetSyncStatusResponseDto): SyncStatusSnapshot {
  return {
    orgId,
    status,
    unsent,
    unsentElsewhere,
    live,
    restored,
    pulled,
    next,
  };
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
  return new DisconnectCommand({
    orgId: input.orgId,
    leavesBehind: input.leavesBehind ?? false,
  });
}

export function toWakeSyncCommand(input: WakeSyncInput): WakeSyncCommand {
  return new WakeSyncCommand({ orgId: input.orgId });
}

export function toListUnsentQuery({ orgId }: ListUnsentInput): ListUnsentQuery {
  return new ListUnsentQuery({ orgId });
}

function toUnsentItem({
  id,
  kind,
  rowId,
  taskId,
  taskTitle,
  title,
  path,
  threadId,
  deleted,
  reason,
  since,
  nextAttemptAt,
  retries,
  retryable,
  copies,
  inside,
  tooLarge,
}: UnsentItemResponseDto): UnsentItem {
  return {
    id,
    kind,
    rowId,
    taskId,
    taskTitle,
    title,
    path,
    threadId,
    deleted,
    reason,
    since,
    nextAttemptAt,
    retries,
    retryable,
    copies,
    inside,
    tooLarge,
  };
}

export function toUnsentList(items: UnsentItemResponseDto[]): UnsentList {
  return { items: items.map(toUnsentItem) };
}

export function toUnsentTextQuery({
  orgId,
  id,
}: UnsentTextInput): GetUnsentTextQuery {
  return new GetUnsentTextQuery({ orgId, id });
}

export function toUnsentText(text: string | null): UnsentText {
  return { text };
}

export function toRetryUnsentCommand({
  orgId,
  ids,
}: RetryUnsentInput): RetryUnsentCommand {
  return new RetryUnsentCommand({ orgId, ids });
}

export function toDismissUnsentCommand({
  orgId,
  id,
}: DismissUnsentInput): DismissUnsentCommand {
  return new DismissUnsentCommand({ orgId, id });
}

export function toSyncDone(_done: void): SyncDone {
  return null;
}
