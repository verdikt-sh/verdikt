import {
  type AppAnswer,
  type AppRequestMessage,
  HOST_APP_ANSWERED,
  HOST_APP_REQUEST,
  HOST_CONNECT,
  HOST_ENV,
  HOST_FATAL,
  HOST_FATAL_REASON,
  HOST_FOLDER_PICKED,
  HOST_KEEP_AWAKE,
  HOST_LOOK_PRESENCE,
  HOST_MIGRATING,
  HOST_CLEAR_NOTIFICATIONS,
  HOST_NOTIFICATION_PERMISSION,
  HOST_NOTIFICATION_TESTED,
  HOST_NOTIFY,
  HOST_OPEN_NOTIFICATION_SETTINGS,
  HOST_PAGE_GONE,
  HOST_PRESENCE_SEEN,
  HOST_TEST_NOTIFICATION,
  HOST_WAKE,
  HOST_PICK_FOLDER,
  HOST_PTY_CHANNEL,
  HOST_CLEAR_PAGE_CACHE,
  HOST_SECRET_REQUEST,
  type ClearPageCacheMessage,
  type PageCacheClearedMessage,
  HOST_SERVICE,
  HOST_SHUTDOWN,
  HOST_SHORTCUT_CHANGES,
  HOST_THEME,
  type HostFatalReason,
  type HostPresence,
  type HostSecretAnswer,
  type HostSecretRequest,
  type HostTheme,
  type HostToParentMessage,
  isHostToParentMessage,
} from "@repo/host/host-protocol";
import {
  isPtyProcessToParentMessage,
  PTY_PROCESS_CHANNEL,
  PTY_PROCESS_SERVICE,
  PTY_PROCESS_SHUTDOWN,
  type PtyProcessToParentMessage,
} from "@repo/host/pty-process-protocol";
import type {
  Notification,
  NotificationPermission,
  NotificationScope,
  ShortcutChanges,
} from "@repo/sdk/electron-bridge";
import type { MessagePortMain } from "electron";

import {
  type ChildControl,
  type ChildSettings,
  UtilityChildSupervisor,
} from "./utility-child-supervisor.js";

type HostReadyEvent = {
  pid: number;
  bootMs: number;
  spawnToReadyMs: number;
  generation: number;
};

type PtyProcessReadyEvent = {
  pid: number;
  spawnToReadyMs: number;
  generation: number;
};

export type HostSupervisorOptions = ChildSettings & {
  entry: string;
  env: Record<string, string>;
};

export type PtyProcessSupervisorOptions = ChildSettings & {
  entry: string;
};

type Listeners<T> = {
  add(listener: (value: T) => void): void;
  fire(value: T): void;
};

function listeners<T = void>(): Listeners<T> {
  const all: ((value: T) => void)[] = [];
  return {
    add: (listener) => {
      all.push(listener);
    },
    fire: (value) => {
      for (const listener of all) {
        listener(value);
      }
    },
  };
}

export const HOST_STOP_TIMEOUT_MS = 4000;
export const HOST_KILL_TIMEOUT_MS = 1000;

const RUN_AS_NODE = "ELECTRON_RUN_AS_NODE";
const HALTING_REASONS: ReadonlySet<HostFatalReason> = new Set([
  HOST_FATAL_REASON.databaseFromNewerVersion,
  HOST_FATAL_REASON.diskFull,
]);

export class HostSupervisor {
  private readonly child: UtilityChildSupervisor<HostToParentMessage>;
  private readonly queuedPorts: MessagePortMain[] = [];
  private readonly readyListeners = listeners<HostReadyEvent>();
  private readonly fatalListeners = listeners<HostFatalReason>();
  private readonly themeListeners = listeners<HostTheme>();
  private readonly shortcutChangesListeners = listeners<ShortcutChanges>();
  private readonly secretListeners = listeners<HostSecretRequest>();
  private readonly clearPageCacheListeners = listeners<ClearPageCacheMessage>();
  private readonly pickFolderListeners = listeners<string>();
  private readonly notifyListeners = listeners<Notification>();
  private readonly testNotificationListeners = listeners<string>();
  private readonly notificationSettingsListeners = listeners();
  private readonly clearNotificationsListeners = listeners<NotificationScope>();
  private readonly lookPresenceListeners = listeners<string>();
  private readonly keepAwakeListeners = listeners<boolean>();
  private readonly appRequestListeners = listeners<AppRequestMessage>();
  private readonly lostListeners = listeners();
  private readonly restartReadyListeners = listeners();
  private readonly exitListeners = listeners();
  private wasReady = false;
  private gaveUp = false;
  private stopped = false;

  public constructor(private readonly options: HostSupervisorOptions) {
    this.child = new UtilityChildSupervisor({
      ...options,
      service: HOST_SERVICE,
      env: () => ({
        ...process.env,
        ...options.env,
        [HOST_ENV.runId]: options.run,
        [HOST_ENV.hostStart]: this.wasReady ? "restart" : "app",
      }),
      shutdownMessage: { type: HOST_SHUTDOWN },
      isMessage: isHostToParentMessage,
      onMessage: (message, control) => this.onMessage(message, control),
      onSpawn: () => {
        for (const port of this.queuedPorts.splice(0)) {
          this.child.post({ type: HOST_CONNECT }, [port]);
        }
      },
      onExit: () => {
        if (this.child.isHalted()) {
          this.closeQueuedPorts();
        }
        this.exitListeners.fire();
      },
      onGiveUp: () => {
        this.gaveUp = true;
        this.closeQueuedPorts();
        this.lostListeners.fire();
      },
    });
  }

  public start(): void {
    this.child.start();
  }

  public onReady(listener: (event: HostReadyEvent) => void): void {
    this.readyListeners.add(listener);
  }

  public onFatal(listener: (reason: HostFatalReason) => void): void {
    this.fatalListeners.add(listener);
  }

  public onTheme(listener: (theme: HostTheme) => void): void {
    this.themeListeners.add(listener);
  }

  public onShortcutChanges(listener: (changes: ShortcutChanges) => void): void {
    this.shortcutChangesListeners.add(listener);
  }

  public onSecretRequest(listener: (request: HostSecretRequest) => void): void {
    this.secretListeners.add(listener);
  }

  public answerSecret(answer: HostSecretAnswer): void {
    this.child.post(answer, []);
  }

  public onClearPageCache(
    listener: (message: ClearPageCacheMessage) => void,
  ): void {
    this.clearPageCacheListeners.add(listener);
  }

  public pageCacheCleared(message: PageCacheClearedMessage): void {
    this.child.post(message, []);
  }

  public onLost(listener: () => void): void {
    this.lostListeners.add(listener);
  }

  public onPickFolder(listener: (requestId: string) => void): void {
    this.pickFolderListeners.add(listener);
  }

  public folderPicked(requestId: string, path: string | null): void {
    this.child.post({ type: HOST_FOLDER_PICKED, requestId, path }, []);
  }

  public onAppRequest(listener: (message: AppRequestMessage) => void): void {
    this.appRequestListeners.add(listener);
  }

  public appAnswered(requestId: string, answer: AppAnswer): void {
    this.child.post({ type: HOST_APP_ANSWERED, requestId, answer }, []);
  }

  public onNotify(listener: (notification: Notification) => void): void {
    this.notifyListeners.add(listener);
  }

  public onTestNotification(listener: (requestId: string) => void): void {
    this.testNotificationListeners.add(listener);
  }

  public onOpenNotificationSettings(listener: () => void): void {
    this.notificationSettingsListeners.add(listener);
  }

  public onClearNotifications(
    listener: (scope: NotificationScope) => void,
  ): void {
    this.clearNotificationsListeners.add(listener);
  }

  public notificationTested(
    requestId: string,
    permission: NotificationPermission,
  ): void {
    this.child.post(
      { type: HOST_NOTIFICATION_TESTED, requestId, permission },
      [],
    );
  }

  public notificationPermission(permission: NotificationPermission): void {
    this.child.post({ type: HOST_NOTIFICATION_PERMISSION, permission }, []);
  }

  public onLookPresence(listener: (requestId: string) => void): void {
    this.lookPresenceListeners.add(listener);
  }

  public presenceSeen(requestId: string, presence: HostPresence | null): void {
    this.child.post({ type: HOST_PRESENCE_SEEN, requestId, presence }, []);
  }

  public onKeepAwake(listener: (isAwake: boolean) => void): void {
    this.keepAwakeListeners.add(listener);
  }

  public onRestartReady(listener: () => void): void {
    this.restartReadyListeners.add(listener);
  }

  public onExit(listener: () => void): void {
    this.exitListeners.add(listener);
  }

  public connect(port: MessagePortMain): void {
    if (this.child.isClosed()) {
      port.close();
      return;
    }
    if (!this.child.post({ type: HOST_CONNECT }, [port])) {
      this.queuedPorts.push(port);
    }
  }

  public isLost(): boolean {
    return this.gaveUp && !this.stopped;
  }

  public restart(): void {
    if (!this.isLost()) {
      return;
    }
    this.gaveUp = false;
    this.child.startAfresh();
  }

  public linkPtyProcess(port: MessagePortMain): void {
    if (!this.child.post({ type: HOST_PTY_CHANNEL }, [port])) {
      port.close();
    }
  }

  public pageGone(): void {
    this.child.post({ type: HOST_PAGE_GONE }, []);
  }

  public wake(): void {
    this.child.post({ type: HOST_WAKE }, []);
  }

  public stop(): Promise<void> {
    this.stopped = true;
    this.closeQueuedPorts();
    return this.child.stop();
  }

  private onMessage(message: HostToParentMessage, control: ChildControl): void {
    const { logger } = this.options;
    const { generation } = control;
    if (message.type === HOST_FATAL) {
      logger.error("host reported a fatal error", {
        reason: message.reason,
        generation,
      });
      if (HALTING_REASONS.has(message.reason)) {
        control.halt();
      }
      this.fatalListeners.fire(message.reason);
      return;
    }
    if (message.type === HOST_MIGRATING) {
      logger.info("host is migrating its database", { generation });
      control.extendBoot(this.options.policy.migrationDeadlineMs);
      return;
    }
    if (message.type === HOST_THEME) {
      this.themeListeners.fire(message.theme);
      return;
    }
    if (message.type === HOST_SHORTCUT_CHANGES) {
      this.shortcutChangesListeners.fire(message.changes);
      return;
    }
    if (message.type === HOST_SECRET_REQUEST) {
      this.secretListeners.fire(message);
      return;
    }
    if (message.type === HOST_CLEAR_PAGE_CACHE) {
      this.clearPageCacheListeners.fire(message);
      return;
    }
    if (message.type === HOST_PICK_FOLDER) {
      this.pickFolderListeners.fire(message.requestId);
      return;
    }
    if (message.type === HOST_APP_REQUEST) {
      this.appRequestListeners.fire(message);
      return;
    }
    if (message.type === HOST_NOTIFY) {
      this.notifyListeners.fire(message.notification);
      return;
    }
    if (message.type === HOST_TEST_NOTIFICATION) {
      this.testNotificationListeners.fire(message.requestId);
      return;
    }
    if (message.type === HOST_LOOK_PRESENCE) {
      this.lookPresenceListeners.fire(message.requestId);
      return;
    }
    if (message.type === HOST_KEEP_AWAKE) {
      this.keepAwakeListeners.fire(message.isAwake);
      return;
    }
    if (message.type === HOST_OPEN_NOTIFICATION_SETTINGS) {
      this.notificationSettingsListeners.fire();
      return;
    }
    if (message.type === HOST_CLEAR_NOTIFICATIONS) {
      this.clearNotificationsListeners.fire(message.scope);
      return;
    }
    const spawnToReadyMs = control.ready();
    this.readyListeners.fire({
      pid: message.pid,
      bootMs: message.bootMs,
      spawnToReadyMs,
      generation,
    });
    this.wasReady = true;
    if (generation > 1) {
      this.restartReadyListeners.fire();
    }
  }

  private closeQueuedPorts(): void {
    for (const port of this.queuedPorts.splice(0)) {
      port.close();
    }
  }
}

export class PtyProcessSupervisor {
  private readonly child: UtilityChildSupervisor<PtyProcessToParentMessage>;
  private readonly readyListeners = listeners<PtyProcessReadyEvent>();
  private readonly exitListeners = listeners();

  public constructor(options: PtyProcessSupervisorOptions) {
    this.child = new UtilityChildSupervisor({
      ...options,
      service: PTY_PROCESS_SERVICE,
      env: () => {
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          [HOST_ENV.runId]: options.run,
        };
        Reflect.deleteProperty(env, RUN_AS_NODE);
        return env;
      },
      shutdownMessage: { type: PTY_PROCESS_SHUTDOWN },
      isMessage: isPtyProcessToParentMessage,
      onMessage: (message, control) => {
        this.readyListeners.fire({
          pid: message.pid,
          spawnToReadyMs: control.ready(),
          generation: control.generation,
        });
      },
      onSpawn: () => {},
      onExit: () => this.exitListeners.fire(),
      onGiveUp: () => {
        options.logger.fatal(
          "pty process keeps failing: no terminal opens until the host restarts",
        );
      },
    });
  }

  public start(): void {
    this.child.startAfresh();
  }

  public onReady(listener: (event: PtyProcessReadyEvent) => void): void {
    this.readyListeners.add(listener);
  }

  public onExit(listener: () => void): void {
    this.exitListeners.add(listener);
  }

  public suspend(): Promise<void> {
    return this.child.suspend();
  }

  public link(port: MessagePortMain): void {
    if (!this.child.post({ type: PTY_PROCESS_CHANNEL }, [port])) {
      port.close();
    }
  }

  public stop(): Promise<void> {
    return this.child.stop();
  }
}
