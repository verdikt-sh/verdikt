import type { PageCachesPort } from "@repo/core/modules/app-storage/adapters/page-caches/page-caches.port";
import type {
  CoreEnvironmentKey,
  ReleaseChannel as CoreReleaseChannel,
} from "@repo/core/modules/config/config.config";
import {
  type AppLink,
  isAppLink,
  isReleaseVersion,
} from "@repo/sdk/electron-bridge";
import {
  type Notification,
  type NotificationPermission,
  type NotificationScope,
  notificationPermissionSchema,
  notificationSchema,
  notificationScopeSchema,
} from "@repo/sdk/notification";
import {
  type DarkTheme,
  darkThemeSchema,
  type LightTheme,
  lightThemeSchema,
  type ShortcutChanges,
  shortcutChangesSchema,
  type ThemeMode,
  themeModeSchema,
} from "@repo/sdk/preference";
import { THEMES } from "@repo/sdk/themes";

export const HOST_CONNECT = "verdikt:host:connect";
export const HOST_SHUTDOWN = "verdikt:host:shutdown";
export const HOST_READY = "verdikt:host:ready";
export const HOST_FATAL = "verdikt:host:fatal";
export const HOST_MIGRATING = "verdikt:host:migrating";
export const HOST_PTY_CHANNEL = "verdikt:host:pty-channel";
export const HOST_PAGE_GONE = "verdikt:host:page-gone";
export const HOST_WAKE = "verdikt:host:wake";
export const HOST_THEME = "verdikt:host:theme";
export const HOST_SHORTCUT_CHANGES = "verdikt:host:shortcut-changes";
export const HOST_SECRET_REQUEST = "verdikt:host:secret-request";
export const HOST_SECRET_ANSWER = "verdikt:host:secret-answer";
export const HOST_CLEAR_PAGE_CACHE = "verdikt:host:clear-page-cache";
export const HOST_PAGE_CACHE_CLEARED = "verdikt:host:page-cache-cleared";
export const HOST_PICK_FOLDER = "verdikt:host:pick-folder";
export const HOST_FOLDER_PICKED = "verdikt:host:folder-picked";
export const HOST_NOTIFY = "verdikt:host:notify";
export const HOST_TEST_NOTIFICATION = "verdikt:host:test-notification";
export const HOST_NOTIFICATION_TESTED = "verdikt:host:notification-tested";
export const HOST_NOTIFICATION_PERMISSION =
  "verdikt:host:notification-permission";
export const HOST_OPEN_NOTIFICATION_SETTINGS =
  "verdikt:host:open-notification-settings";
export const HOST_CLEAR_NOTIFICATIONS = "verdikt:host:clear-notifications";
export const HOST_LOOK_PRESENCE = "verdikt:host:look-presence";
export const HOST_PRESENCE_SEEN = "verdikt:host:presence-seen";
export const HOST_KEEP_AWAKE = "verdikt:host:keep-awake";
export const HOST_APP_REQUEST = "verdikt:host:app-request";
export const HOST_APP_ANSWERED = "verdikt:host:app-answered";

export const HOST_SERVICE = "host";

export const HOST_FATAL_REASON = {
  bootFailed: "boot-failed",
  crashed: "crashed",
  databaseFromNewerVersion: "database-from-newer-version",
  diskFull: "disk-full",
} as const;

export type HostFatalReason =
  (typeof HOST_FATAL_REASON)[keyof typeof HOST_FATAL_REASON];

export type ReleaseChannel = CoreReleaseChannel;

export type HostTheme = {
  mode: ThemeMode;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
};

const DEFAULT_LIGHT_THEME: LightTheme = "light";
const DEFAULT_DARK_THEME: DarkTheme = "dark";

export const DEFAULT_HOST_THEME: HostTheme = {
  mode: "system",
  lightTheme: DEFAULT_LIGHT_THEME,
  darkTheme: DEFAULT_DARK_THEME,
};

export function readHostTheme({
  mode,
  lightTheme,
  darkTheme,
}: Record<keyof HostTheme, unknown>): HostTheme | null {
  const known = themeModeSchema.safeParse(mode);
  return known.success
    ? {
        mode: known.data,
        lightTheme: lightThemeSchema
          .catch(DEFAULT_LIGHT_THEME)
          .parse(lightTheme),
        darkTheme: darkThemeSchema.catch(DEFAULT_DARK_THEME).parse(darkTheme),
      }
    : null;
}

export function backgroundOf(shown: LightTheme | DarkTheme): string {
  const found = THEMES.find((theme) => theme.id === shown) ?? THEMES[0];
  return found.background;
}

function isHostTheme(value: unknown): value is HostTheme {
  return (
    themeModeSchema.safeParse(field(value, "mode")).success &&
    lightThemeSchema.safeParse(field(value, "lightTheme")).success &&
    darkThemeSchema.safeParse(field(value, "darkTheme")).success
  );
}

export const HOST_SECRET_ACTIONS = ["encrypt", "decrypt"] as const;

export type HostSecretAction = (typeof HOST_SECRET_ACTIONS)[number];

export type HostSecretRequest = {
  type: typeof HOST_SECRET_REQUEST;
  id: string;
  action: HostSecretAction;
  text: string;
};

export type HostSecretAnswer = {
  type: typeof HOST_SECRET_ANSWER;
  id: string;
  text: string | null;
};

export const HOST_PAGE_CACHES = [
  "files",
  "code",
  "shaders",
] as const satisfies readonly Parameters<PageCachesPort["clear"]>[0][];

export type HostPageCache = (typeof HOST_PAGE_CACHES)[number];

export type ClearPageCacheMessage = {
  type: typeof HOST_CLEAR_PAGE_CACHE;
  requestId: string;
  cache: HostPageCache;
};

export type PageCacheClearedMessage = {
  type: typeof HOST_PAGE_CACHE_CLEARED;
  requestId: string;
  isCleared: boolean;
};

export const HOST_ENV = {
  nodeEnv: "NODE_ENV",
  databasePath: "VERDIKT_DB_PATH",
  version: "VERDIKT_APP_VERSION",
  channel: "VERDIKT_APP_CHANNEL",
  adapters: "VERDIKT_HOST_ADAPTERS",
  hostStart: "VERDIKT_HOST_START",
  logsDir: "VERDIKT_LOGS_DIR",
  shellEnvironment: "VERDIKT_SHELL_ENV",
  agentCommandExecutable: "VERDIKT_AGENT_COMMAND_EXECUTABLE",
  commandClient: "VERDIKT_COMMAND_CLIENT",
  compileCacheDir: "VERDIKT_COMPILE_CACHE_DIR",
  runId: "VERDIKT_RUN_ID",
  testAgents: "VERDIKT_TEST_AGENTS",
  testServer: "VERDIKT_TEST_SERVER",
  testSync: "VERDIKT_TEST_SYNC",
  testReleases: "VERDIKT_TEST_RELEASES",
  testLoad: "VERDIKT_TEST_LOAD",
} as const satisfies Record<
  string,
  | CoreEnvironmentKey
  | "VERDIKT_COMPILE_CACHE_DIR"
  | "VERDIKT_RUN_ID"
  | "VERDIKT_TEST_AGENTS"
  | "VERDIKT_TEST_SERVER"
  | "VERDIKT_TEST_SYNC"
  | "VERDIKT_TEST_RELEASES"
  | "VERDIKT_TEST_LOAD"
>;

export type FolderPickedMessage = {
  type: typeof HOST_FOLDER_PICKED;
  requestId: string;
  path: string | null;
};

export type PickFolderMessage = {
  type: typeof HOST_PICK_FOLDER;
  requestId: string;
};

export type NotifyMessage = {
  type: typeof HOST_NOTIFY;
  notification: Notification;
};

export type TestNotificationMessage = {
  type: typeof HOST_TEST_NOTIFICATION;
  requestId: string;
};

export type NotificationTestedMessage = {
  type: typeof HOST_NOTIFICATION_TESTED;
  requestId: string;
  permission: NotificationPermission;
};

export type ClearNotificationsMessage = {
  type: typeof HOST_CLEAR_NOTIFICATIONS;
  scope: NotificationScope;
};

export type AppRequest =
  | { kind: "show"; link: AppLink | null }
  | { kind: "quit" }
  | { kind: "move" }
  | { kind: "install-update"; version: string };

export const APP_ANSWERS = [
  "done",
  "not-needed",
  "outside-applications",
  "notice-only",
  "failed",
] as const;

export type AppAnswer = (typeof APP_ANSWERS)[number];

export type AppRequestMessage = {
  type: typeof HOST_APP_REQUEST;
  requestId: string;
  request: AppRequest;
};

export type AppAnsweredMessage = {
  type: typeof HOST_APP_ANSWERED;
  requestId: string;
  answer: AppAnswer;
};

export type HostPresence = { isLocked: boolean; idleMs: number };

export type LookPresenceMessage = {
  type: typeof HOST_LOOK_PRESENCE;
  requestId: string;
};

export type PresenceSeenMessage = {
  type: typeof HOST_PRESENCE_SEEN;
  requestId: string;
  presence: HostPresence | null;
};

export type KeepAwakeMessage = {
  type: typeof HOST_KEEP_AWAKE;
  isAwake: boolean;
};

export type NotificationPermissionMessage = {
  type: typeof HOST_NOTIFICATION_PERMISSION;
  permission: NotificationPermission;
};

export type ParentToHostMessage =
  | { type: typeof HOST_CONNECT }
  | { type: typeof HOST_PTY_CHANNEL }
  | { type: typeof HOST_PAGE_GONE }
  | { type: typeof HOST_WAKE }
  | { type: typeof HOST_SHUTDOWN }
  | HostSecretAnswer
  | PageCacheClearedMessage
  | FolderPickedMessage
  | NotificationTestedMessage
  | AppAnsweredMessage
  | PresenceSeenMessage
  | NotificationPermissionMessage;

const PARENT_SIGNALS = [
  HOST_CONNECT,
  HOST_PTY_CHANNEL,
  HOST_PAGE_GONE,
  HOST_WAKE,
  HOST_SHUTDOWN,
] as const;

export type HostToParentMessage =
  | { type: typeof HOST_READY; bootMs: number; pid: number }
  | { type: typeof HOST_FATAL; reason: HostFatalReason; message: string }
  | { type: typeof HOST_MIGRATING }
  | { type: typeof HOST_THEME; theme: HostTheme }
  | { type: typeof HOST_SHORTCUT_CHANGES; changes: ShortcutChanges }
  | HostSecretRequest
  | ClearPageCacheMessage
  | PickFolderMessage
  | NotifyMessage
  | TestNotificationMessage
  | { type: typeof HOST_OPEN_NOTIFICATION_SETTINGS }
  | AppRequestMessage
  | LookPresenceMessage
  | KeepAwakeMessage
  | ClearNotificationsMessage;

export function messageType(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, "type")
    : null;
}

export function readRunId(env: NodeJS.ProcessEnv): string | null {
  const run = env[HOST_ENV.runId];
  return run === undefined || run === "" ? null : run;
}

function isSecretAction(value: unknown): value is HostSecretAction {
  return HOST_SECRET_ACTIONS.some((action) => action === value);
}

function field(value: unknown, name: string): unknown {
  return Reflect.get(Object(value), name);
}

function isRequestId(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isPageCacheAnswer(value: unknown): boolean {
  return (
    isRequestId(field(value, "requestId")) &&
    typeof field(value, "isCleared") === "boolean"
  );
}

function isPageCacheRequest(value: unknown): boolean {
  const cache = field(value, "cache");
  return (
    isRequestId(field(value, "requestId")) &&
    HOST_PAGE_CACHES.some((known) => known === cache)
  );
}

function isPresence(value: unknown): value is HostPresence {
  const idleMs = field(value, "idleMs");
  return (
    typeof field(value, "isLocked") === "boolean" &&
    typeof idleMs === "number" &&
    Number.isFinite(idleMs) &&
    idleMs >= 0
  );
}

function isAppRequest(value: unknown): value is AppRequest {
  const kind = field(value, "kind");
  if (kind === "show") {
    const link = field(value, "link");
    return link === null || isAppLink(link);
  }
  if (kind === "install-update") {
    return isReleaseVersion(field(value, "version"));
  }
  return kind === "quit" || kind === "move";
}

export function isParentToHostMessage(
  value: unknown,
): value is ParentToHostMessage {
  const type = messageType(value);
  if (type === HOST_SECRET_ANSWER) {
    const text = field(value, "text");
    return (
      typeof field(value, "id") === "string" &&
      (text === null || typeof text === "string")
    );
  }
  if (type === HOST_PAGE_CACHE_CLEARED) {
    return isPageCacheAnswer(value);
  }
  if (type === HOST_FOLDER_PICKED) {
    const path: unknown = Reflect.get(Object(value), "path");
    return (
      isRequestId(Reflect.get(Object(value), "requestId")) &&
      (path === null || (typeof path === "string" && path !== ""))
    );
  }
  if (type === HOST_NOTIFICATION_TESTED) {
    return (
      isRequestId(field(value, "requestId")) &&
      notificationPermissionSchema.safeParse(field(value, "permission")).success
    );
  }
  if (type === HOST_APP_ANSWERED) {
    const answer = field(value, "answer");
    return (
      isRequestId(field(value, "requestId")) &&
      APP_ANSWERS.some((known) => known === answer)
    );
  }
  if (type === HOST_PRESENCE_SEEN) {
    const presence = field(value, "presence");
    return (
      isRequestId(field(value, "requestId")) &&
      (presence === null || isPresence(presence))
    );
  }
  if (type === HOST_NOTIFICATION_PERMISSION) {
    return notificationPermissionSchema.safeParse(field(value, "permission"))
      .success;
  }
  return PARENT_SIGNALS.some((signal) => signal === type);
}

export function isHostToParentMessage(
  value: unknown,
): value is HostToParentMessage {
  const type = messageType(value);
  if (type === HOST_THEME) {
    return isHostTheme(field(value, "theme"));
  }
  if (type === HOST_SHORTCUT_CHANGES) {
    return shortcutChangesSchema.safeParse(field(value, "changes")).success;
  }
  if (type === HOST_SECRET_REQUEST) {
    return (
      typeof field(value, "id") === "string" &&
      isSecretAction(field(value, "action")) &&
      typeof field(value, "text") === "string"
    );
  }
  if (type === HOST_CLEAR_PAGE_CACHE) {
    return isPageCacheRequest(value);
  }
  if (type === HOST_PICK_FOLDER) {
    return isRequestId(Reflect.get(Object(value), "requestId"));
  }
  if (type === HOST_NOTIFY) {
    return notificationSchema.safeParse(field(value, "notification")).success;
  }
  if (type === HOST_TEST_NOTIFICATION || type === HOST_LOOK_PRESENCE) {
    return isRequestId(field(value, "requestId"));
  }
  if (type === HOST_APP_REQUEST) {
    return (
      isRequestId(field(value, "requestId")) &&
      isAppRequest(field(value, "request"))
    );
  }
  if (type === HOST_KEEP_AWAKE) {
    return typeof field(value, "isAwake") === "boolean";
  }
  if (type === HOST_CLEAR_NOTIFICATIONS) {
    return notificationScopeSchema.safeParse(field(value, "scope")).success;
  }
  return (
    type === HOST_READY ||
    type === HOST_FATAL ||
    type === HOST_MIGRATING ||
    type === HOST_OPEN_NOTIFICATION_SETTINGS
  );
}
