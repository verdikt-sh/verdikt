import type {
  Notification,
  NotificationScope,
  NotificationTarget,
} from "@repo/core/modules/notification/domain/notification/notification.types";

export const NOTIFIER_PORT = Symbol("NOTIFIER_PORT");

export type { Notification, NotificationScope, NotificationTarget };

export const NOTIFICATION_PERMISSIONS = [
  "unknown",
  "allowed",
  "blocked",
] as const;

export type NotificationPermission = (typeof NOTIFICATION_PERMISSIONS)[number];

export interface NotifierPort {
  notify(notification: Notification): Promise<void>;
  test(): Promise<NotificationPermission>;
  openSystemSettings(): Promise<void>;
  clear(scope: NotificationScope): Promise<void>;
  permission(): NotificationPermission;
}

export interface NotifierDelegates {
  notify: (notification: Notification) => Promise<void>;
  test: () => Promise<NotificationPermission>;
  openSystemSettings: () => Promise<void>;
  clear: (scope: NotificationScope) => Promise<void>;
  permission: () => NotificationPermission;
}
