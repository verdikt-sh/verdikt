import type { NotificationPermission } from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export interface GetNotificationPermissionResponseDto {
  permission: NotificationPermission;
}
