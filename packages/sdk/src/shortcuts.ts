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

export const SHORTCUT_GROUPS = [
  "General",
  "Window",
  "Tasks",
  "Tabs",
  "Open file",
  "Flows",
  "Terminal",
] as const;

export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export type Shortcut = {
  id: string;
  label: string;
  group: ShortcutGroup;
  route: "main" | "page" | "local";
  acts: boolean;
  editable: boolean;
  holdsTyping: boolean;
  darwin: readonly ShortcutBinding[];
  linux: readonly ShortcutBinding[] | null;
};

export type KeyPress = {
  key: string;
  code: string;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
};

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];

export type ShortcutFired = { id: ShortcutId; index: number };

export type HeldShortcut = ShortcutFired & { hold: number };

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const USUAL = {
  route: "main",
  acts: true,
  editable: true,
  holdsTyping: false,
} as const;

const FIXED = { ...USUAL, editable: false } as const;

const ASCII = /^[ -~]+$/;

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

function controlAlt(
  key: string,
  code: string,
  match: ShortcutBinding["match"],
): ShortcutBinding {
  return { ...control(command(key, code, match)), alt: true };
}

export const SHORTCUTS = [
  {
    id: "command-menu",
    label: "Command menu",
    group: "General",
    ...USUAL,
    holdsTyping: true,
    darwin: [command("k", "KeyK", "key")],
    linux: [controlShift("k", "KeyK", "key")],
  },
  {
    id: "settings",
    label: "Settings",
    group: "General",
    ...USUAL,
    darwin: [command(",", "Comma", "key")],
    linux: null,
  },
  {
    id: "find",
    label: "Find in the document or the terminal",
    group: "General",
    ...USUAL,
    darwin: [command("f", "KeyF", "key")],
    linux: [controlShift("f", "KeyF", "key")],
  },
  {
    id: "back",
    label: "Back",
    group: "General",
    ...USUAL,
    darwin: [command("[", "BracketLeft", "code")],
    linux: [controlShift("[", "BracketLeft", "code")],
  },
  {
    id: "forward",
    label: "Forward",
    group: "General",
    ...USUAL,
    darwin: [{ ...command("]", "BracketRight", "code"), yieldsTo: ["+"] }],
    linux: [controlShift("]", "BracketRight", "code")],
  },
  {
    id: "confirm",
    label: "Confirm (except in the terminal)",
    group: "General",
    ...FIXED,
    route: "local",
    darwin: [command("Enter", "Enter", "key")],
    linux: null,
  },
  {
    id: "close",
    label: "Close, or go back",
    group: "General",
    ...FIXED,
    route: "page",
    darwin: [{ ...command("Escape", "Escape", "key"), meta: false }],
    linux: null,
  },
  {
    id: "toggle-sidebar",
    label: "Show or hide the sidebar",
    group: "Window",
    ...USUAL,
    darwin: [command("b", "KeyB", "key")],
    linux: [controlShift("b", "KeyB", "key")],
  },
  {
    id: "toggle-right-panel",
    label: "Show or hide the right panel",
    group: "Window",
    ...USUAL,
    darwin: [{ ...command("b", "KeyB", "code"), alt: true }],
    linux: null,
  },
  {
    id: "new-task",
    label: "New task",
    group: "Tasks",
    ...USUAL,
    darwin: [command("n", "KeyN", "key")],
    linux: [controlShift("n", "KeyN", "key")],
  },
  {
    id: "go-to-task",
    label: "Go to task 1 to 9",
    group: "Tasks",
    ...FIXED,
    darwin: DIGITS.map((digit) => command(digit, `Digit${digit}`, "code")),
    linux: null,
  },
  {
    id: "open-in-editor",
    label: "Open the task in your editor",
    group: "Tasks",
    ...USUAL,
    darwin: [command("o", "KeyO", "key")],
    linux: [controlShift("o", "KeyO", "key")],
  },
  {
    id: "open-in-finder",
    label: "Open the task's folder",
    group: "Tasks",
    ...USUAL,
    darwin: [{ ...command("o", "KeyO", "key"), shift: true }],
    linux: [controlAlt("o", "KeyO", "key")],
  },
  {
    id: "label-task",
    label: "Label the open task",
    group: "Tasks",
    ...USUAL,
    holdsTyping: true,
    darwin: [command("l", "KeyL", "key")],
    linux: [controlShift("l", "KeyL", "key")],
  },
  {
    id: "mark-unread",
    label: "Mark as unread",
    group: "Tasks",
    ...FIXED,
    route: "local",
    darwin: [{ ...command("u", "KeyU", "key"), meta: false }],
    linux: null,
  },
  {
    id: "answer-question",
    label: "Go to the question of the agent",
    group: "Tasks",
    ...USUAL,
    darwin: [{ ...command("a", "KeyA", "code"), alt: true }],
    linux: null,
  },
  {
    id: "open-file",
    label: "Open a file in a tab",
    group: "Tabs",
    ...USUAL,
    holdsTyping: true,
    darwin: [command("t", "KeyT", "key"), command("p", "KeyP", "key")],
    linux: [controlShift("t", "KeyT", "key"), controlShift("p", "KeyP", "key")],
  },
  {
    id: "close-tab",
    label: "Close the tab",
    group: "Tabs",
    ...USUAL,
    darwin: [command("w", "KeyW", "key")],
    linux: [controlShift("w", "KeyW", "key")],
  },
  {
    id: "reopen-tab",
    label: "Reopen the last closed tab",
    group: "Tabs",
    ...USUAL,
    darwin: [{ ...command("t", "KeyT", "key"), shift: true }],
    linux: [{ ...controlAlt("t", "KeyT", "key"), shift: true }],
  },
  {
    id: "next-tab",
    label: "Next tab",
    group: "Tabs",
    ...USUAL,
    darwin: [
      control(command("Tab", "Tab", "key")),
      { ...command("]", "BracketRight", "code"), shift: true },
    ],
    linux: [control(command("Tab", "Tab", "key"))],
  },
  {
    id: "previous-tab",
    label: "Previous tab",
    group: "Tabs",
    ...USUAL,
    darwin: [
      controlShift("Tab", "Tab", "key"),
      { ...command("[", "BracketLeft", "code"), shift: true },
    ],
    linux: [controlShift("Tab", "Tab", "key")],
  },
  {
    id: "go-to-tab",
    label: "Go to tab 1 to 8, or the last with 9",
    group: "Tabs",
    ...FIXED,
    darwin: DIGITS.map((digit) =>
      control(command(digit, `Digit${digit}`, "code")),
    ),
    linux: DIGITS.map((digit) => controlAlt(digit, `Digit${digit}`, "code")),
  },
  {
    id: "show-file-full-page",
    label: "Show the open file full page",
    group: "Open file",
    ...USUAL,
    darwin: [{ ...command("Enter", "Enter", "key"), shift: true }],
    linux: null,
  },
  {
    id: "switch-view",
    label: "Switch the active tab between rendered and source",
    group: "Open file",
    ...USUAL,
    darwin: [{ ...command("u", "KeyU", "code"), alt: true }],
    linux: null,
  },
  {
    id: "copy-contents",
    label: "Copy the contents of the open file",
    group: "Open file",
    ...USUAL,
    darwin: [{ ...command("c", "KeyC", "key"), shift: true }],
    linux: [{ ...controlShift("c", "KeyC", "code"), alt: true }],
  },
  {
    id: "copy-path",
    label: "Copy the path of the open file",
    group: "Open file",
    ...USUAL,
    darwin: [{ ...command("c", "KeyC", "code"), alt: true }],
    linux: null,
  },
  {
    id: "next-flow-step",
    label: "Next step of the flow",
    group: "Flows",
    ...USUAL,
    darwin: [{ ...command("Enter", "Enter", "key"), alt: true }],
    linux: null,
  },
  {
    id: "toggle-flow-graph",
    label: "Open or close the flow graph",
    group: "Flows",
    ...USUAL,
    darwin: [{ ...command("g", "KeyG", "code"), alt: true }],
    linux: null,
  },
  {
    id: "copy-in-terminal",
    label: "Copy the selection in the terminal",
    group: "Terminal",
    ...FIXED,
    route: "local",
    darwin: [],
    linux: [controlShift("c", "KeyC", "key")],
  },
  {
    id: "paste-in-terminal",
    label: "Paste in the terminal",
    group: "Terminal",
    ...FIXED,
    route: "local",
    darwin: [],
    linux: [controlShift("v", "KeyV", "key")],
  },
] as const satisfies readonly Shortcut[];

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

export function holdOf(fired: ShortcutFired): number | null {
  const hold: unknown = Reflect.get(fired, "hold");
  return typeof hold === "number" ? hold : null;
}
