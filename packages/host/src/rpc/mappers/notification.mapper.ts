import { OpenNotificationSettingsCommand } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command";
import { TestNotificationCommand } from "@repo/core/modules/notification/commands/test-notification/test-notification.command";
import type { TestNotificationResponseDto } from "@repo/core/modules/notification/commands/test-notification/test-notification.response.dto";
import { GetNotificationPermissionQuery } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query";
import type { GetNotificationPermissionResponseDto } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.response.dto";
import type {
  NotificationDone,
  NotificationPermissionAnswer,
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
