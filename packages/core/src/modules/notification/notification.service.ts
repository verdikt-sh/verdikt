import { Inject, Injectable } from "@nestjs/common";
import {
  NOTIFIER_PORT,
  type NotificationPermission,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export type {
  Notification,
  NotificationPermission,
  NotificationTarget,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
export type { NotifierDelegates } from "@repo/core/modules/notification/adapters/notifier/delegated-notifier.adapter";

@Injectable()
export class NotificationService {
  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
  ) {}

  public test(): Promise<NotificationPermission> {
    return this.notifier.test();
  }

  public openSystemSettings(): Promise<void> {
    return this.notifier.openSystemSettings();
  }

  public permission(): NotificationPermission {
    return this.notifier.permission();
  }
}
