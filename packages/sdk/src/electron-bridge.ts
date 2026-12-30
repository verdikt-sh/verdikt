import type {
  Notification,
  NotificationScope,
  NotificationTarget,
} from "./notification.contract.js";
import type { UpdateBlock } from "./release.contract.js";

export type { ShortcutChord, ShortcutChanges } from "./preference.contract.js";
export type {
  Notification,
  NotificationPermission,
  NotificationScope,
  NotificationTarget,
} from "./notification.contract.js";
export type { UpdateBlock } from "./release.contract.js";

export const HOST_PORT_REQUEST = "verdikt:host-port-request";
export const HOST_PORT_MESSAGE = "verdikt:host-port";
export const HOST_LOST_MESSAGE = "verdikt:host-lost";
export const HOST_RESTART_REQUEST = "verdikt:host-restart-request";
export const HOST_EXTRA_PORT_REQUEST = "verdikt:host-extra-port-request";
export const HOST_EXTRA_PORT_MESSAGE = "verdikt:host-extra-port";
export const SHORTCUT_MESSAGE = "verdikt:shortcut";
export const TYPING_READY_MESSAGE = "verdikt:typing-ready";
export const SHORTCUT_RECORDING_MESSAGE = "verdikt:shortcut-recording";
export const SHORTCUT_PRESS_MESSAGE = "verdikt:shortcut-press";
export const APP_LINK_REQUEST = "verdikt:app-link-request";
export const APP_LINK_MESSAGE = "verdikt:app-link";
export const QUIT_REQUEST_MESSAGE = "verdikt:quit-request";
export const QUIT_ANSWER_MESSAGE = "verdikt:quit-answer";
export const FULL_SCREEN_MESSAGE = "verdikt:full-screen";
export const NOTIFICATION_MESSAGE = "verdikt:notification";
export const PROBLEM_REPORT_REQUEST = "verdikt:problem-report-request";
export const PROBLEM_REPORT_MESSAGE = "verdikt:problem-report";
export const ACTIVITY_PREFIX = "verdikt:activity ";
export const UPDATE_REQUEST = "verdikt:update-request";
export const UPDATE_READY_MESSAGE = "verdikt:update-ready";
export const UPDATE_INSTALL_REQUEST = "verdikt:update-install-request";
export const UPDATE_BLOCKED_MESSAGE = "verdikt:update-blocked";
export const APP_MOVE_REQUEST = "verdikt:app-move-request";
export const UPDATE_CHECK_MESSAGE = "verdikt:update-check";
export const DESKTOP_GLOBAL = "verdiktDesktop";
export const DOCUMENT_FRAME_SCHEME = "verdikt-document";
export const DOCUMENT_FRAME_URL = `${DOCUMENT_FRAME_SCHEME}://frame/`;

export type DesktopBridge = {
  platform: string;
  versions: { electron: string; chrome: string; node: string };
  pathOfFile: (file: File) => string | null;
};

export type HostPortRequest = { type: typeof HOST_PORT_REQUEST };
export type HostPortMessage = { type: typeof HOST_PORT_MESSAGE };
export type HostLostMessage = { type: typeof HOST_LOST_MESSAGE };
export type HostRestartRequest = { type: typeof HOST_RESTART_REQUEST };

export const APP_LINK_KINDS = ["join", "reset"] as const;

export type AccessAppLink = {
  kind: (typeof APP_LINK_KINDS)[number];
  server: string;
  token: string;
};

export type DocAppLink = {
  kind: "doc";
  server: string;
  taskId: string;
  path: string;
};

export type NotificationAppLink = {
  kind: "notification";
  target: NotificationTarget;
};

export type PlaceAppLink = {
  kind: "place";
  taskId: string;
  path: string | null;
  orgId: string | null;
  memberTask: boolean;
};

export type AppLink =
  | AccessAppLink
  | DocAppLink
  | NotificationAppLink
  | PlaceAppLink;

const DOC_APP_LINK_FIELDS = ["kind", "server", "taskId", "path"] as const;

function isAccessAppLink(value: object): boolean {
  const kind: unknown = Reflect.get(value, "kind");
  return (
    APP_LINK_KINDS.some((known) => known === kind) &&
    typeof Reflect.get(value, "server") === "string" &&
    typeof Reflect.get(value, "token") === "string"
  );
}

function isDocAppLink(value: object): boolean {
  const keys = Object.keys(value);
  return (
    Reflect.get(value, "kind") === "doc" &&
    keys.length === DOC_APP_LINK_FIELDS.length &&
    DOC_APP_LINK_FIELDS.every(
      (field) => typeof Reflect.get(value, field) === "string",
    )
  );
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isSeq(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isFlag(value: unknown): boolean {
  return typeof value === "boolean";
}

const NOTIFICATION_TARGET_FIELDS: Record<
  NotificationTarget["kind"],
  Record<string, (value: unknown) => boolean>
> = {
  session: { taskId: isText, sessionId: isText },
  step: { taskId: isText, runId: isText, seq: isSeq },
  thread: {
    orgId: isText,
    taskId: isText,
    memberTask: isFlag,
    path: isText,
    threadId: isText,
  },
  task: { taskId: isText },
  storage: { orgId: isText },
  agents: {},
  unsent: { orgId: isText },
  organisation: { orgId: isText },
  automation: { automationId: isText },
  "held-run": { automationId: isText, occurrenceId: isText },
};

export function isNotificationTarget(
  value: unknown,
): value is NotificationTarget {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const kind: unknown = Reflect.get(value, "kind");
  const known = Object.entries(NOTIFICATION_TARGET_FIELDS).find(
    ([name]) => name === kind,
  );
  if (known === undefined) {
    return false;
  }
  const fields = Object.entries(known[1]);
  return (
    Object.keys(value).length === fields.length + 1 &&
    fields.every(([field, fits]) => fits(Reflect.get(value, field)))
  );
}

export const NOTIFICATION_KINDS = [
  "reply-finished",
  "needs-you",
  "step-failed",
  "comment",
  "storage",
] as const;

export const NOTIFICATION_ID_MAX_LENGTH = 200;

export const NOTIFICATION_TEXT_MAX_LENGTH = 2000;

const NOTIFICATION_FIELDS = 7;

function isNotificationText(value: unknown): boolean {
  return (
    typeof value === "string" && value.length <= NOTIFICATION_TEXT_MAX_LENGTH
  );
}

export function isNotification(value: unknown): value is Notification {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const id: unknown = Reflect.get(value, "id");
  const kind: unknown = Reflect.get(value, "kind");
  return (
    Object.keys(value).length === NOTIFICATION_FIELDS &&
    isText(id) &&
    id.length <= NOTIFICATION_ID_MAX_LENGTH &&
    NOTIFICATION_KINDS.some((known) => known === kind) &&
    isNotificationText(Reflect.get(value, "title")) &&
    isNotificationText(Reflect.get(value, "subtitle")) &&
    isNotificationText(Reflect.get(value, "body")) &&
    isNotificationTarget(Reflect.get(value, "target")) &&
    typeof Reflect.get(value, "sound") === "boolean"
  );
}

function isNotificationAppLink(value: object): boolean {
  return (
    Reflect.get(value, "kind") === "notification" &&
    Object.keys(value).length === 2 &&
    isNotificationTarget(Reflect.get(value, "target"))
  );
}

const PLACE_APP_LINK_FIELDS = 5;

function isPlaceAppLink(value: object): boolean {
  const path: unknown = Reflect.get(value, "path");
  const orgId: unknown = Reflect.get(value, "orgId");
  return (
    Reflect.get(value, "kind") === "place" &&
    Object.keys(value).length === PLACE_APP_LINK_FIELDS &&
    isText(Reflect.get(value, "taskId")) &&
    (path === null || isText(path)) &&
    (orgId === null || isText(orgId)) &&
    typeof Reflect.get(value, "memberTask") === "boolean"
  );
}

export function isAppLink(value: unknown): value is AppLink {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    isAccessAppLink(value) ||
    isDocAppLink(value) ||
    isNotificationAppLink(value) ||
    isPlaceAppLink(value)
  );
}

export function readAppLink(value: unknown): AppLink | null {
  if (!isAppLink(value)) {
    return null;
  }
  if (value.kind === "doc") {
    const { kind, server, taskId, path } = value;
    return { kind, server, taskId, path };
  }
  if (value.kind === "notification") {
    return { kind: value.kind, target: { ...value.target } };
  }
  if (value.kind === "place") {
    const { kind, taskId, path, orgId, memberTask } = value;
    return { kind, taskId, path, orgId, memberTask };
  }
  return { kind: value.kind, server: value.server, token: value.token };
}

export const PROBLEM_REPORT_ASKS = ["report", "copy-diagnostics"] as const;

export type ProblemReportAsk = (typeof PROBLEM_REPORT_ASKS)[number];

export function isProblemReportAsk(value: unknown): value is ProblemReportAsk {
  return PROBLEM_REPORT_ASKS.some((ask) => ask === value);
}

const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d+)?$/;

export function isReleaseVersion(value: unknown): value is string {
  return typeof value === "string" && RELEASE_VERSION.test(value);
}

export const UPDATE_BLOCKS = ["outside-applications", "notice-only"] as const;

export function isUpdateBlock(value: unknown): value is UpdateBlock {
  return UPDATE_BLOCKS.some((block) => block === value);
}

export const QUIT_ANSWERS = ["quit", "keep", "asking"] as const;

export type QuitAnswer = (typeof QUIT_ANSWERS)[number];

export type QuitDecision = Exclude<QuitAnswer, "asking">;

export type QuitSubject = "app" | "window";

export function isQuitAnswer(value: unknown): value is QuitAnswer {
  return QUIT_ANSWERS.some((answer) => answer === value);
}

const RUN_INTERRUPTED_ID = "run-interrupted:";
const STOPPED_STEP_IDS = ["step-failed:", "step-held:", RUN_INTERRUPTED_ID];

export function isInNotificationScope(
  { id, target }: Pick<Notification, "id" | "target">,
  scope: NotificationScope,
): boolean {
  switch (scope.kind) {
    case "notification":
      return id === scope.id;
    case "session":
      return target.kind === "session" && target.sessionId === scope.sessionId;
    case "failed-steps":
      return (
        STOPPED_STEP_IDS.some((start) => id.startsWith(start)) &&
        target.kind === "step" &&
        target.runId === scope.runId
      );
    case "run":
      return target.kind === "step" && target.runId === scope.runId;
    case "task":
      return (
        (target.kind === "session" ||
          target.kind === "step" ||
          target.kind === "task") &&
        target.taskId === scope.taskId &&
        !id.startsWith(RUN_INTERRUPTED_ID)
      );
    case "automation":
    default:
      return (
        (target.kind === "automation" || target.kind === "held-run") &&
        target.automationId === scope.automationId
      );
  }
}

export * from "./keymap.js";
export * from "./shortcut-changes.js";
export * from "./shortcuts.js";
