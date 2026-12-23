import type {
  Notification,
  NotificationPermission,
  NotificationScope,
  NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export class FakeNotifierAdapter implements NotifierPort {
  public readonly notified: Notification[] = [];

  public settingsOpened = 0;

  public readonly cleared: NotificationScope[] = [];

  private known: NotificationPermission = "unknown";

  private answer: NotificationPermission = "allowed";

  public answerTestWith(permission: NotificationPermission): void {
    this.answer = permission;
  }

  public notify(notification: Notification): Promise<void> {
    this.notified.push(notification);
    return Promise.resolve();
  }

  public test(): Promise<NotificationPermission> {
    this.known = this.answer;
    return Promise.resolve(this.known);
  }

  public openSystemSettings(): Promise<void> {
    this.settingsOpened += 1;
    return Promise.resolve();
  }

  public clear(scope: NotificationScope): Promise<void> {
    this.cleared.push(scope);
    return Promise.resolve();
  }

  public permission(): NotificationPermission {
    return this.known;
  }
}
