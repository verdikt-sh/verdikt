import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toDisconnectCommand,
  toDismissUnsentCommand,
  toGetSyncAnnouncementQuery,
  toGetSyncStatusQuery,
  toSyncAnnouncement,
  toSyncDone,
  toListUnsentQuery,
  toRetryUnsentCommand,
  toSyncStatusSnapshot,
  toUnsentList,
  toUnsentText,
  toUnsentTextQuery,
  toWakeSyncCommand,
} from "@repo/host/rpc/mappers/sync.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const syncRouter = {
  status: os.sync.status.handler(async ({ context }) =>
    toSyncStatusSnapshot(
      await context.queryBus.execute(toGetSyncStatusQuery()),
    ),
  ),
  watchStatus: os.sync.watchStatus.handler(({ context, input, signal }) =>
    context.sync.watchStatus(input, { signal }),
  ),
  watchRefusalNotices: os.sync.watchRefusalNotices.handler(
    ({ context, signal }) => context.sync.watchRefusalNotices({ signal }),
  ),
  announcement: os.sync.announcement.handler(async ({ context }) =>
    toSyncAnnouncement(
      await context.queryBus.execute(toGetSyncAnnouncementQuery()),
    ),
  ),
  disconnect: os.sync.disconnect.handler(async ({ context, input }) =>
    toSyncDone(await context.commandBus.execute(toDisconnectCommand(input))),
  ),
  listUnsent: os.sync.listUnsent.handler(async ({ context, input }) =>
    toUnsentList(await context.queryBus.execute(toListUnsentQuery(input))),
  ),
  unsentText: os.sync.unsentText.handler(async ({ context, input }) =>
    toUnsentText(await context.queryBus.execute(toUnsentTextQuery(input))),
  ),
  retryUnsent: os.sync.retryUnsent.handler(async ({ context, input }) =>
    toSyncDone(await context.commandBus.execute(toRetryUnsentCommand(input))),
  ),
  dismissUnsent: os.sync.dismissUnsent.handler(async ({ context, input }) =>
    toSyncDone(await context.commandBus.execute(toDismissUnsentCommand(input))),
  ),
  wake: os.sync.wake.handler(async ({ context, input }) =>
    toSyncDone(await context.commandBus.execute(toWakeSyncCommand(input))),
  ),
};
