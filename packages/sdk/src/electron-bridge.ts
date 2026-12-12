import type { NotificationTarget } from "./notification.contract.js";

export type {
  Notification,
  NotificationPermission,
  NotificationTarget,
} from "./notification.contract.js";

export const HOST_PORT_REQUEST = "verdikt:host-port-request";
export const HOST_PORT_MESSAGE = "verdikt:host-port";
export const HOST_LOST_MESSAGE = "verdikt:host-lost";
export const HOST_RESTART_REQUEST = "verdikt:host-restart-request";
export const HOST_EXTRA_PORT_REQUEST = "verdikt:host-extra-port-request";
export const HOST_EXTRA_PORT_MESSAGE = "verdikt:host-extra-port";
export const SHORTCUT_MESSAGE = "verdikt:shortcut";
export const TYPING_READY_MESSAGE = "verdikt:typing-ready";
export const APP_LINK_REQUEST = "verdikt:app-link-request";
export const APP_LINK_MESSAGE = "verdikt:app-link";
export const QUIT_REQUEST_MESSAGE = "verdikt:quit-request";
export const QUIT_ANSWER_MESSAGE = "verdikt:quit-answer";
export const FULL_SCREEN_MESSAGE = "verdikt:full-screen";
export const NOTIFICATION_MESSAGE = "verdikt:notification";
export const PROBLEM_REPORT_REQUEST = "verdikt:problem-report-request";
export const PROBLEM_REPORT_MESSAGE = "verdikt:problem-report";
export const ACTIVITY_PREFIX = "verdikt:activity ";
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

export type AppLink = AccessAppLink | DocAppLink | NotificationAppLink;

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

export function isNotificationTarget(
  value: unknown,
): value is NotificationTarget {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const kind: unknown = Reflect.get(value, "kind");
  const keys = Object.keys(value).length;
  if (kind === "session") {
    return (
      keys === 3 &&
      isText(Reflect.get(value, "taskId")) &&
      isText(Reflect.get(value, "sessionId"))
    );
  }
  return (
    kind === "thread" &&
    keys === 5 &&
    isText(Reflect.get(value, "taskId")) &&
    typeof Reflect.get(value, "memberTask") === "boolean" &&
    isText(Reflect.get(value, "path")) &&
    isText(Reflect.get(value, "threadId"))
  );
}

function isNotificationAppLink(value: object): boolean {
  return (
    Reflect.get(value, "kind") === "notification" &&
    Object.keys(value).length === 2 &&
    isNotificationTarget(Reflect.get(value, "target"))
  );
}

export function isAppLink(value: unknown): value is AppLink {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    isAccessAppLink(value) ||
    isDocAppLink(value) ||
    isNotificationAppLink(value)
  );
}

export const PROBLEM_REPORT_ASKS = ["report", "copy-diagnostics"] as const;

export type ProblemReportAsk = (typeof PROBLEM_REPORT_ASKS)[number];

export function isProblemReportAsk(value: unknown): value is ProblemReportAsk {
  return PROBLEM_REPORT_ASKS.some((ask) => ask === value);
}

export const QUIT_ANSWERS = ["quit", "keep", "asking"] as const;

export type QuitAnswer = (typeof QUIT_ANSWERS)[number];

export type QuitDecision = Exclude<QuitAnswer, "asking">;

export type QuitSubject = "app" | "window";

export function isQuitAnswer(value: unknown): value is QuitAnswer {
  return QUIT_ANSWERS.some((answer) => answer === value);
}

export const TERMINAL_PORT_FRAME = "verdikt:terminal-port";

export const MAX_INPUT_CHARS = 65_536;

export function isAcknowledgement(frame: unknown): frame is number {
  return Number.isSafeInteger(frame) && Number(frame) >= 0;
}

export type TerminalPortFrame = {
  type: typeof TERMINAL_PORT_FRAME;
  terminalId: string;
};

export function isTerminalPortFrame(
  value: unknown,
): value is TerminalPortFrame {
  return (
    typeof value === "object" &&
    value !== null &&
    Reflect.get(value, "type") === TERMINAL_PORT_FRAME &&
    typeof Reflect.get(value, "terminalId") === "string"
  );
}

export type ShortcutBinding = {
  key: string;
  code: string;
  match: "key" | "code";
  meta: boolean;
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
  yieldsTo: readonly string[];
};

export type Shortcut = {
  id: string;
  label: string;
  route: "main" | "page" | "local";
  acts: boolean;
  replacesMenuRole: "close" | null;
  holdsTyping: boolean;
  darwin: readonly ShortcutBinding[];
  linux: readonly ShortcutBinding[] | null;
};

function command(
  key: string,
  code: string,
  match: ShortcutBinding["match"],
): ShortcutBinding {
  return {
    key,
    code,
    match,
    meta: true,
    alt: false,
    shift: false,
    ctrl: false,
    yieldsTo: [],
  };
}

function control(binding: ShortcutBinding): ShortcutBinding {
  return binding.meta ? { ...binding, meta: false, ctrl: true } : binding;
}

function controlShift(
  key: string,
  code: string,
  match: ShortcutBinding["match"],
): ShortcutBinding {
  return { ...control(command(key, code, match)), shift: true };
}

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export const SHORTCUTS = [
  {
    id: "command-menu",
    label: "Command menu",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: true,
    darwin: [command("k", "KeyK", "key")],
    linux: [controlShift("k", "KeyK", "key")],
  },
  {
    id: "new-task",
    label: "New task",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("n", "KeyN", "key")],
    linux: [controlShift("n", "KeyN", "key")],
  },
  {
    id: "toggle-sidebar",
    label: "Show or hide the sidebar",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("b", "KeyB", "key")],
    linux: [controlShift("b", "KeyB", "key")],
  },
  {
    id: "toggle-right-panel",
    label: "Show or hide the right panel",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("b", "KeyB", "code"), alt: true }],
    linux: null,
  },
  {
    id: "open-in-editor",
    label: "Open the task in the first item of Open in",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("o", "KeyO", "key")],
    linux: [controlShift("o", "KeyO", "key")],
  },
  {
    id: "open-in-finder",
    label: "Open the task's folder",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("o", "KeyO", "key"), shift: true }],
    linux: [{ ...control(command("o", "KeyO", "key")), alt: true }],
  },
  {
    id: "show-file-full-page",
    label: "Show the open file full page",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("Enter", "Enter", "key"), shift: true }],
    linux: null,
  },
  {
    id: "settings",
    label: "Settings",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command(",", "Comma", "key")],
    linux: null,
  },
  {
    id: "go-to-task",
    label: "Go to task 1 to 9",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: DIGITS.map((digit) => command(digit, `Digit${digit}`, "code")),
    linux: null,
  },
  {
    id: "back",
    label: "Back",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("[", "BracketLeft", "code")],
    linux: [controlShift("[", "BracketLeft", "code")],
  },
  {
    id: "forward",
    label: "Forward",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("]", "BracketRight", "code"), yieldsTo: ["+"] }],
    linux: [controlShift("]", "BracketRight", "code")],
  },
  {
    id: "find",
    label: "Find in the document or the terminal",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("f", "KeyF", "key")],
    linux: [controlShift("f", "KeyF", "key")],
  },
  {
    id: "copy-contents",
    label: "Copy the contents of the open file",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("c", "KeyC", "key"), shift: true }],
    linux: [{ ...controlShift("c", "KeyC", "code"), alt: true }],
  },
  {
    id: "copy-path",
    label: "Copy the path of the open file",
    route: "main",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("c", "KeyC", "code"), alt: true }],
    linux: null,
  },
  {
    id: "close-tab",
    label: "Close the tab",
    route: "main",
    acts: true,
    replacesMenuRole: "close",
    holdsTyping: false,
    darwin: [command("w", "KeyW", "key")],
    linux: [controlShift("w", "KeyW", "key")],
  },
  {
    id: "close",
    label: "Close, or go back",
    route: "page",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("Escape", "Escape", "key"), meta: false }],
    linux: null,
  },
  {
    id: "confirm",
    label: "Confirm (except in the terminal)",
    route: "local",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [command("Enter", "Enter", "key")],
    linux: null,
  },
  {
    id: "copy-in-terminal",
    label: "Copy the selection in the terminal",
    route: "local",
    acts: true,
    holdsTyping: false,
    replacesMenuRole: null,
    darwin: [],
    linux: [controlShift("c", "KeyC", "key")],
  },
  {
    id: "paste-in-terminal",
    label: "Paste in the terminal",
    route: "local",
    acts: true,
    holdsTyping: false,
    replacesMenuRole: null,
    darwin: [],
    linux: [controlShift("v", "KeyV", "key")],
  },
  {
    id: "mark-unread",
    label: "Mark as unread",
    route: "local",
    acts: true,
    replacesMenuRole: null,
    holdsTyping: false,
    darwin: [{ ...command("u", "KeyU", "key"), meta: false }],
    linux: null,
  },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];

export function bindingsOn(
  shortcut: Shortcut,
  platform: string,
): readonly ShortcutBinding[] {
  if (platform === "darwin") {
    return shortcut.darwin;
  }
  if (platform === "linux") {
    return shortcut.linux ?? shortcut.darwin.map(control);
  }
  return [];
}

export type KeyPress = {
  key: string;
  code: string;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
};

const ASCII = /^[ -~]+$/;

export function pressMatchesBinding(
  press: KeyPress,
  binding: ShortcutBinding,
): boolean {
  const sameModifiers =
    press.meta === binding.meta &&
    press.alt === binding.alt &&
    press.shift === binding.shift &&
    press.ctrl === binding.ctrl;
  if (!sameModifiers || binding.yieldsTo.includes(press.key)) {
    return false;
  }
  if (binding.match === "code" || !ASCII.test(press.key)) {
    return press.code === binding.code;
  }
  return press.key.toLowerCase() === binding.key.toLowerCase();
}

export type ShortcutFired = { id: ShortcutId; index: number };

export function isShortcutFired(value: unknown): value is ShortcutFired {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const id: unknown = Reflect.get(value, "id");
  const index: unknown = Reflect.get(value, "index");
  return (
    SHORTCUTS.some((shortcut) => shortcut.id === id) &&
    Number.isSafeInteger(index) &&
    Number(index) >= 0
  );
}
