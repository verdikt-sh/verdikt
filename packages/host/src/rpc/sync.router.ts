import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toDisconnectCommand,
  toGetSyncAnnouncementQuery,
  toGetSyncStatusQuery,
  toSyncAnnouncement,
  toSyncDone,
  toSyncStatusSnapshot,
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
  wake: os.sync.wake.handler(async ({ context, input }) =>
    toSyncDone(await context.commandBus.execute(toWakeSyncCommand(input))),
  ),
};
