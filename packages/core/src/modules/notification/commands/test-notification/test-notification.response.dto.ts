import type { NotificationPermission } from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export interface TestNotificationResponseDto {
  permission: NotificationPermission;
}
