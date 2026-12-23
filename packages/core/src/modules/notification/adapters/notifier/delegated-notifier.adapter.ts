import type {
  Notification,
  NotificationPermission,
  NotificationScope,
  NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export interface NotifierDelegates {
  notify: (notification: Notification) => Promise<void>;
  test: () => Promise<NotificationPermission>;
  openSystemSettings: () => Promise<void>;
  clear: (scope: NotificationScope) => Promise<void>;
  permission: () => NotificationPermission;
}

export class DelegatedNotifierAdapter implements NotifierPort {
  public constructor(private readonly delegates: NotifierDelegates) {}

  public async notify(notification: Notification): Promise<void> {
    await this.delegates.notify(notification);
  }

  public async test(): Promise<NotificationPermission> {
    return this.delegates.test();
  }

  public async openSystemSettings(): Promise<void> {
    await this.delegates.openSystemSettings();
  }

  public async clear(scope: NotificationScope): Promise<void> {
    await this.delegates.clear(scope);
  }

  public permission(): NotificationPermission {
    return this.delegates.permission();
  }
}
