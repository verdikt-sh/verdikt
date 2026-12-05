import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetNotificationPermissionQuery,
  toNotificationDone,
  toNotificationPermission,
  toOpenNotificationSettingsCommand,
  toTestNotificationCommand,
} from "@repo/host/rpc/mappers/notification.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const notificationRouter = {
  permission: os.notification.permission.handler(async ({ context }) =>
    toNotificationPermission(
      await context.queryBus.execute(toGetNotificationPermissionQuery()),
    ),
  ),
  test: os.notification.test.handler(async ({ context }) =>
    toNotificationPermission(
      await context.commandBus.execute(toTestNotificationCommand()),
    ),
  ),
  openSystemSettings: os.notification.openSystemSettings.handler(
    async ({ context }) =>
      toNotificationDone(
        await context.commandBus.execute(toOpenNotificationSettingsCommand()),
      ),
  ),
};
