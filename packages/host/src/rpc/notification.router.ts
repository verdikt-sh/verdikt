import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAddedNotifierTool,
  toAddNotifierToolCommand,
  toChangeNotifierToolCommand,
  toChooseNotificationEventCommand,
  toGetNotificationPermissionQuery,
  toGetNotificationPlacesQuery,
  toListSentNotificationsQuery,
  toNotificationDone,
  toNotificationPermission,
  toNotificationPlaces,
  toOpenNotificationSettingsCommand,
  toRemoveNotifierToolCommand,
  toSentNotifications,
  toTestNotificationCommand,
  toTestNotifierToolCommand,
} from "@repo/host/rpc/mappers/notification.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const notificationRouter = {
  places: os.notification.places.handler(async ({ context }) =>
    toNotificationPlaces(
      await context.queryBus.execute(toGetNotificationPlacesQuery()),
    ),
  ),
  sent: os.notification.sent.handler(async ({ input, context }) =>
    toSentNotifications(
      await context.queryBus.execute(toListSentNotificationsQuery(input)),
    ),
  ),
  choose: os.notification.choose.handler(async ({ input, context }) =>
    toNotificationDone(
      await context.commandBus.execute(toChooseNotificationEventCommand(input)),
    ),
  ),
  addTool: os.notification.addTool.handler(async ({ input, context }) =>
    toAddedNotifierTool(
      await context.commandBus.execute(toAddNotifierToolCommand(input)),
    ),
  ),
  changeTool: os.notification.changeTool.handler(async ({ input, context }) =>
    toNotificationDone(
      await context.commandBus.execute(toChangeNotifierToolCommand(input)),
    ),
  ),
  removeTool: os.notification.removeTool.handler(async ({ input, context }) =>
    toNotificationDone(
      await context.commandBus.execute(toRemoveNotifierToolCommand(input)),
    ),
  ),
  testTool: os.notification.testTool.handler(async ({ input, context }) =>
    toNotificationDone(
      await context.commandBus.execute(toTestNotifierToolCommand(input)),
    ),
  ),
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
