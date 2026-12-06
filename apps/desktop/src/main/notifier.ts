import type { Logger } from "@repo/logging/logger";
import { NOTIFICATION_MESSAGE } from "@repo/sdk/electron-bridge";
import type {
  Notification,
  NotificationPermission,
  NotificationTarget,
} from "@repo/sdk/electron-bridge";

export const NOTIFICATION_BURST_MS = 2_000;
const TEST_ANSWER_WITHIN_MS = 5_000;
const REMEMBERED_IDS = 500;
const HELD_NOTIFICATIONS = 50;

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

type SessionShown = { shown: ShownNotification; kind: Notification["kind"] };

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
  private readonly seen = new Set<string>();
  private readonly bySession = new Map<string, SessionShown>();
  private known: NotificationPermission;
  private lastSoundAt: number | null = null;

  public constructor(private readonly options: NotifierOptions) {
    this.known = options.supported ? "unknown" : "blocked";
  }

  public notify(notification: Notification): void {
    if (this.seen.has(notification.id)) {
      return;
    }
    this.remember(notification.id);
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
    if (target.kind !== "session") {
      this.show(this.systemOptions(notification), target);
      return;
    }
    const held = this.bySession.get(target.sessionId) ?? null;
    if (held !== null && outranks(held.kind, notification.kind)) {
      return;
    }
    this.clearSession(target.sessionId);
    const shown = this.show(this.systemOptions(notification), target);
    this.bySession.set(target.sessionId, { shown, kind: notification.kind });
  }

  public clearSession(sessionId: string): void {
    const held = this.bySession.get(sessionId) ?? null;
    if (held === null) {
      return;
    }
    this.forget(held.shown);
    held.shown.close();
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
    for (const [sessionId, held] of this.bySession) {
      if (held.shown === shown) {
        this.bySession.delete(sessionId);
      }
    }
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
    if (this.holding.size > HELD_NOTIFICATIONS) {
      const oldest = this.holding.values().next().value;
      if (oldest !== undefined) {
        this.holding.delete(oldest);
      }
    }
  }

  private learn(permission: NotificationPermission): void {
    if (permission === this.known) {
      return;
    }
    this.known = permission;
    this.options.permissionChanged(permission);
  }

  private remember(id: string): void {
    this.seen.add(id);
    if (this.seen.size > REMEMBERED_IDS) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
  }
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
