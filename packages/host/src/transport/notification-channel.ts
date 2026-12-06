import { randomUUID } from "node:crypto";

import {
  HOST_CLEAR_SESSION_NOTIFICATIONS,
  HOST_NOTIFY,
  HOST_OPEN_NOTIFICATION_SETTINGS,
  HOST_TEST_NOTIFICATION,
  type HostToParentMessage,
} from "@repo/host/host-protocol";
import {
  type Notification,
  type NotificationPermission,
  notificationSchema,
} from "@repo/sdk/notification";

type NotificationMessage = Extract<
  HostToParentMessage,
  {
    type:
      | typeof HOST_NOTIFY
      | typeof HOST_TEST_NOTIFICATION
      | typeof HOST_OPEN_NOTIFICATION_SETTINGS
      | typeof HOST_CLEAR_SESSION_NOTIFICATIONS;
  }
>;

export interface NotificationChannelOptions {
  send: (message: NotificationMessage) => void;
  newRequestId?: () => string;
}

export class NotificationChannel {
  private readonly waiting = new Map<
    string,
    (permission: NotificationPermission) => void
  >();
  private readonly send: (message: NotificationMessage) => void;
  private readonly newRequestId: () => string;
  private known: NotificationPermission = "unknown";
  private lost = false;

  public constructor({ send, newRequestId }: NotificationChannelOptions) {
    this.send = send;
    this.newRequestId = newRequestId ?? randomUUID;
  }

  public notify(notification: Notification): Promise<void> {
    const checked = notificationSchema.safeParse(notification);
    if (!checked.success) {
      return Promise.reject(
        new TypeError("the notification does not match the contract", {
          cause: checked.error,
        }),
      );
    }
    if (!this.lost) {
      this.send({ type: HOST_NOTIFY, notification: checked.data });
    }
    return Promise.resolve();
  }

  public test(): Promise<NotificationPermission> {
    if (this.lost) {
      return Promise.resolve(this.known);
    }
    const requestId = this.newRequestId();
    const answered = Promise.withResolvers<NotificationPermission>();
    this.waiting.set(requestId, answered.resolve);
    this.send({ type: HOST_TEST_NOTIFICATION, requestId });
    return answered.promise;
  }

  public openSystemSettings(): Promise<void> {
    if (!this.lost) {
      this.send({ type: HOST_OPEN_NOTIFICATION_SETTINGS });
    }
    return Promise.resolve();
  }

  public clearSession(sessionId: string): Promise<void> {
    if (!this.lost) {
      this.send({ type: HOST_CLEAR_SESSION_NOTIFICATIONS, sessionId });
    }
    return Promise.resolve();
  }

  public permission(): NotificationPermission {
    return this.known;
  }

  public permissionChanged(permission: NotificationPermission): void {
    this.known = permission;
  }

  public tested(requestId: string, permission: NotificationPermission): void {
    this.known = permission;
    const resolve = this.waiting.get(requestId);
    if (resolve === undefined) {
      return;
    }
    this.waiting.delete(requestId);
    resolve(permission);
  }

  public parentLost(): void {
    this.lost = true;
    for (const resolve of this.waiting.values()) {
      resolve(this.known);
    }
    this.waiting.clear();
  }
}
