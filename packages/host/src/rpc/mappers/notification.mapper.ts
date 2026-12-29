import { AddNotifierToolCommand } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.command";
import type { AddNotifierToolResponseDto } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.response.dto";
import { ChangeNotifierToolCommand } from "@repo/core/modules/notification/commands/change-notifier-tool/change-notifier-tool.command";
import { ChooseNotificationEventCommand } from "@repo/core/modules/notification/commands/choose-notification-event/choose-notification-event.command";
import { OpenNotificationSettingsCommand } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command";
import { RemoveNotifierToolCommand } from "@repo/core/modules/notification/commands/remove-notifier-tool/remove-notifier-tool.command";
import { TestNotificationCommand } from "@repo/core/modules/notification/commands/test-notification/test-notification.command";
import type { TestNotificationResponseDto } from "@repo/core/modules/notification/commands/test-notification/test-notification.response.dto";
import { TestNotifierToolCommand } from "@repo/core/modules/notification/commands/test-notifier-tool/test-notifier-tool.command";
import { GetNotificationPermissionQuery } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query";
import type { GetNotificationPermissionResponseDto } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.response.dto";
import { GetNotificationPlacesQuery } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.query";
import type { GetNotificationPlacesResponseDto } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.response.dto";
import { ListSentNotificationsQuery } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.query";
import type { ListSentNotificationsResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";
import type {
  AddedNotifierTool,
  AddNotifierToolInput,
  ChangeNotifierToolInput,
  ChooseNotificationEventInput,
  NotificationDone,
  NotificationPermissionAnswer,
  NotificationPlaces,
  NotifierToolRef,
  SentNotifications,
} from "@repo/sdk/notification";

export function toGetNotificationPermissionQuery(): GetNotificationPermissionQuery {
  return new GetNotificationPermissionQuery();
}

export function toTestNotificationCommand(): TestNotificationCommand {
  return new TestNotificationCommand();
}

export function toOpenNotificationSettingsCommand(): OpenNotificationSettingsCommand {
  return new OpenNotificationSettingsCommand();
}

export function toNotificationPermission({
  permission,
}:
  | GetNotificationPermissionResponseDto
  | TestNotificationResponseDto): NotificationPermissionAnswer {
  return { permission };
}

export function toNotificationDone(_done: void): NotificationDone {
  return null;
}

export function toGetNotificationPlacesQuery(): GetNotificationPlacesQuery {
  return new GetNotificationPlacesQuery();
}

export function toNotificationPlaces({
  deviceEvents,
  tools,
  offered,
}: GetNotificationPlacesResponseDto): NotificationPlaces {
  return { deviceEvents, tools, offered };
}

export function toListSentNotificationsQuery({
  name,
}: NotifierToolRef): ListSentNotificationsQuery {
  return new ListSentNotificationsQuery({ tool: name });
}

export function toSentNotifications({
  sent,
}: ListSentNotificationsResponseDto): SentNotifications {
  return { sent };
}

export function toChooseNotificationEventCommand({
  tool,
  event,
  isOn,
}: ChooseNotificationEventInput): ChooseNotificationEventCommand {
  return new ChooseNotificationEventCommand({ tool, event, isOn });
}

export function toAddNotifierToolCommand({
  name,
  fingerprint,
}: AddNotifierToolInput): AddNotifierToolCommand {
  return new AddNotifierToolCommand({ name, fingerprint });
}

export function toAddedNotifierTool({
  outcome,
}: AddNotifierToolResponseDto): AddedNotifierTool {
  return { outcome };
}

export function toChangeNotifierToolCommand({
  name,
  settings: { sends, answers, replies, mutedRepos },
}: ChangeNotifierToolInput): ChangeNotifierToolCommand {
  return new ChangeNotifierToolCommand({
    name,
    settings: {
      sends: sends ?? null,
      answers: answers ?? null,
      replies: replies ?? null,
      mutedRepos: mutedRepos ?? null,
    },
  });
}

export function toRemoveNotifierToolCommand({
  name,
}: NotifierToolRef): RemoveNotifierToolCommand {
  return new RemoveNotifierToolCommand({ name });
}

export function toTestNotifierToolCommand({
  name,
}: NotifierToolRef): TestNotifierToolCommand {
  return new TestNotifierToolCommand({ name });
}
