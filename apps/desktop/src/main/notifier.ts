import type { Logger } from "@repo/logging/logger";
import { NOTIFICATION_MESSAGE } from "@repo/sdk/electron-bridge";
import type {
  Notification,
  NotificationPermission,
  NotificationScope,
  NotificationTarget,
} from "@repo/sdk/electron-bridge";

import type { HostSupervisor } from "./host-supervisor.js";

export const NOTIFICATION_BURST_MS = 2_000;
const TEST_ANSWER_WITHIN_MS = 5_000;
const REMEMBERED_IDS = 500;
const HELD_NOTIFICATIONS = 50;
const STEP_FAILED_ID = "step-failed:";

export const NOTIFICATION_SETTINGS_PANE =
  "x-apple.systempreferences:com.apple.Notifications-Settings.extension";
const APP_NOTIFICATION_SETTINGS =
  "x-apple.systempreferences:com.apple.preference.notifications?id=";

export const TEST_NOTIFICATION = {
  title: "Notifications are on",
  body: "This is how Verdikt tells you while you are elsewhere.",
} as const;

export type ShownNotificationOptions = {
  title: string;
  subtitle: string;
  body: string;
  silent: boolean;
};

export type ShownNotification = {
  on(event: "show" | "click" | "close", listener: () => void): unknown;
  on(
    event: "failed",
    listener: (event: unknown, error: string) => void,
  ): unknown;
  show(): void;
  close(): void;
};

type HeldNotification = Pick<Notification, "id" | "kind" | "target">;

type NotifierWindow = {
  isFocused(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  webContents: {
    send(
      channel: typeof NOTIFICATION_MESSAGE,
      notification: Notification,
    ): void;
  };
};

type NotifierHost = Pick<
  HostSupervisor,
  | "notificationPermission"
  | "notificationTested"
  | "onClearNotifications"
  | "onNotify"
  | "onOpenNotificationSettings"
  | "onReady"
  | "onTestNotification"
>;

export type NotifierOptions = {
  window: () => NotifierWindow | null;
  create: (options: ShownNotificationOptions) => ShownNotification;
  open: (target: NotificationTarget | null) => void;
  permissionChanged: (permission: NotificationPermission) => void;
  openSystemSettings: (url: string) => Promise<void>;
  bundleId: string | null;
  platform: NodeJS.Platform;
  supported: boolean;
  now: () => number;
  logger: Pick<Logger, "warn">;
};

export class Notifier {
  private readonly holding = new Set<ShownNotification>();
  private readonly seen = new Map<string, HeldNotification>();
  private readonly clearable = new Map<ShownNotification, HeldNotification>();
  private known: NotificationPermission;
  private lastSoundAt: number | null = null;

  public constructor(private readonly options: NotifierOptions) {
    this.known = options.supported ? "unknown" : "blocked";
  }

  public listen(host: NotifierHost): void {
    host.onReady(() => {
      host.notificationPermission(this.permission());
    });
    host.onNotify((notification) => {
      this.notify(notification);
    });
    host.onTestNotification((requestId) => {
      void this.test().then((permission) => {
        host.notificationTested(requestId, permission);
      });
    });
    host.onClearNotifications((scope) => {
      this.clear(scope);
    });
    host.onOpenNotificationSettings(() => {
      void this.openSystemSettings().catch((error: unknown) => {
        this.options.logger.warn("could not open the notification settings", {
          err: error,
        });
      });
    });
  }

  public notify(notification: Notification): void {
    if (this.seen.has(notification.id)) {
      return;
    }
    this.remember(notification);
    const window = this.options.window();
    if (
      window !== null &&
      window.isFocused() &&
      window.isVisible() &&
      !window.isMinimized()
    ) {
      window.webContents.send(NOTIFICATION_MESSAGE, {
        ...notification,
        sound: this.sounds(notification),
      });
      return;
    }
    const { target } = notification;
    if (target.kind === "session") {
      const scope = { kind: "session", sessionId: target.sessionId } as const;
      if (
        this.within(scope).some(([, held]) =>
          outranks(held.kind, notification.kind),
        )
      ) {
        return;
      }
      this.close(scope);
    }
    const shown = this.show(this.systemOptions(notification), target);
    if (target.kind !== "thread" && target.kind !== "storage") {
      this.clearable.set(shown, notification);
      dropOldest(this.clearable, HELD_NOTIFICATIONS);
    }
  }

  public clear(scope: NotificationScope): void {
    for (const [id, told] of this.seen) {
      if (isWithin(told, scope)) {
        this.seen.delete(id);
      }
    }
    this.close(scope);
  }

  private close(scope: NotificationScope): void {
    for (const [shown] of this.within(scope)) {
      this.forget(shown);
      shown.close();
    }
  }

  public test(): Promise<NotificationPermission> {
    const answered = Promise.withResolvers<NotificationPermission>();
    const timer = setTimeout(() => {
      answered.resolve(this.known);
    }, TEST_ANSWER_WITHIN_MS);
    const shown = this.show(
      {
        title: TEST_NOTIFICATION.title,
        subtitle: "",
        body: TEST_NOTIFICATION.body,
        silent: false,
      },
      null,
    );
    const settle = (): void => {
      clearTimeout(timer);
      answered.resolve(this.known);
    };
    shown.on("show", settle);
    shown.on("failed", settle);
    return answered.promise;
  }

  public permission(): NotificationPermission {
    return this.known;
  }

  public held(): number {
    return this.holding.size;
  }

  public async openSystemSettings(): Promise<void> {
    const { bundleId, platform } = this.options;
    if (platform !== "darwin") {
      return;
    }
    await this.options.openSystemSettings(
      bundleId === null
        ? NOTIFICATION_SETTINGS_PANE
        : `${APP_NOTIFICATION_SETTINGS}${bundleId}`,
    );
  }

  private systemOptions(notification: Notification): ShownNotificationOptions {
    return {
      title: notification.title,
      subtitle: notification.subtitle,
      body: notification.body,
      silent: !this.sounds(notification),
    };
  }

  private forget(shown: ShownNotification): void {
    this.holding.delete(shown);
    this.clearable.delete(shown);
  }

  private within(
    scope: NotificationScope,
  ): [ShownNotification, HeldNotification][] {
    return [...this.clearable].filter(([, held]) => isWithin(held, scope));
  }

  private show(
    options: ShownNotificationOptions,
    target: NotificationTarget | null,
  ): ShownNotification {
    const shown = this.options.create(
      this.options.platform === "linux" ? withoutSubtitle(options) : options,
    );
    this.hold(shown);
    shown.on("show", () => {
      this.learn("allowed");
    });
    shown.on("failed", (_event, error) => {
      this.forget(shown);
      this.options.logger.warn("the system did not show a notification", {
        error,
      });
      this.learn("blocked");
    });
    shown.on("click", () => {
      this.forget(shown);
      this.options.open(target);
    });
    shown.on("close", () => {
      this.forget(shown);
    });
    shown.show();
    return shown;
  }

  private sounds(notification: Notification): boolean {
    if (!notification.sound) {
      return false;
    }
    const now = this.options.now();
    if (
      this.lastSoundAt !== null &&
      now - this.lastSoundAt < NOTIFICATION_BURST_MS
    ) {
      return false;
    }
    this.lastSoundAt = now;
    return true;
  }

  private hold(shown: ShownNotification): void {
    this.holding.add(shown);
    dropOldest(this.holding, HELD_NOTIFICATIONS);
  }

  private learn(permission: NotificationPermission): void {
    if (permission === this.known) {
      return;
    }
    this.known = permission;
    this.options.permissionChanged(permission);
  }

  private remember({ id, kind, target }: Notification): void {
    this.seen.set(id, { id, kind, target });
    dropOldest(this.seen, REMEMBERED_IDS);
  }
}

function dropOldest<Key>(
  held: Pick<Set<Key>, "size" | "keys" | "delete">,
  most: number,
): void {
  if (held.size <= most) {
    return;
  }
  for (const oldest of held.keys()) {
    held.delete(oldest);
    return;
  }
}

function isWithin(
  { id, target }: HeldNotification,
  scope: NotificationScope,
): boolean {
  if (scope.kind === "notification") {
    return id === scope.id;
  }
  if (scope.kind === "session") {
    return target.kind === "session" && target.sessionId === scope.sessionId;
  }
  if (scope.kind === "task") {
    return (
      (target.kind === "session" || target.kind === "step") &&
      target.taskId === scope.taskId
    );
  }
  if (scope.kind === "automation") {
    return (
      (target.kind === "automation" || target.kind === "held-run") &&
      target.automationId === scope.automationId
    );
  }
  return (
    target.kind === "step" &&
    target.runId === scope.runId &&
    (scope.kind === "run" || id.startsWith(STEP_FAILED_ID))
  );
}

function outranks(
  held: Notification["kind"],
  incoming: Notification["kind"],
): boolean {
  return held === "needs-you" && incoming === "reply-finished";
}

function withoutSubtitle(
  options: ShownNotificationOptions,
): ShownNotificationOptions {
  return {
    ...options,
    subtitle: "",
    body: [options.subtitle, options.body]
      .filter((line) => line !== "")
      .join("\n"),
  };
}
