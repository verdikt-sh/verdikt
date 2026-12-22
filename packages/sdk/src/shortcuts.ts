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

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const USUAL = {
  route: "main",
  acts: true,
  replacesMenuRole: null,
  holdsTyping: false,
} as const;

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
    ...USUAL,
    holdsTyping: true,
    darwin: [command("k", "KeyK", "key")],
    linux: [controlShift("k", "KeyK", "key")],
  },
  {
    id: "new-task",
    label: "New task",
    ...USUAL,
    darwin: [command("n", "KeyN", "key")],
    linux: [controlShift("n", "KeyN", "key")],
  },
  {
    id: "toggle-sidebar",
    label: "Show or hide the sidebar",
    ...USUAL,
    darwin: [command("b", "KeyB", "key")],
    linux: [controlShift("b", "KeyB", "key")],
  },
  {
    id: "toggle-right-panel",
    label: "Show or hide the right panel",
    ...USUAL,
    darwin: [{ ...command("b", "KeyB", "code"), alt: true }],
    linux: null,
  },
  {
    id: "open-in-editor",
    label: "Open the task in the first item of Open in",
    ...USUAL,
    darwin: [command("o", "KeyO", "key")],
    linux: [controlShift("o", "KeyO", "key")],
  },
  {
    id: "open-in-finder",
    label: "Open the task's folder",
    ...USUAL,
    darwin: [{ ...command("o", "KeyO", "key"), shift: true }],
    linux: [controlAlt("o", "KeyO", "key")],
  },
  {
    id: "show-file-full-page",
    label: "Show the open file full page",
    ...USUAL,
    darwin: [{ ...command("Enter", "Enter", "key"), shift: true }],
    linux: null,
  },
  {
    id: "settings",
    label: "Settings",
    ...USUAL,
    darwin: [command(",", "Comma", "key")],
    linux: null,
  },
  {
    id: "go-to-task",
    label: "Go to task 1 to 9",
    ...USUAL,
    darwin: DIGITS.map((digit) => command(digit, `Digit${digit}`, "code")),
    linux: null,
  },
  {
    id: "back",
    label: "Back",
    ...USUAL,
    darwin: [command("[", "BracketLeft", "code")],
    linux: [controlShift("[", "BracketLeft", "code")],
  },
  {
    id: "forward",
    label: "Forward",
    ...USUAL,
    darwin: [{ ...command("]", "BracketRight", "code"), yieldsTo: ["+"] }],
    linux: [controlShift("]", "BracketRight", "code")],
  },
  {
    id: "find",
    label: "Find in the document or the terminal",
    ...USUAL,
    darwin: [command("f", "KeyF", "key")],
    linux: [controlShift("f", "KeyF", "key")],
  },
  {
    id: "copy-contents",
    label: "Copy the contents of the open file",
    ...USUAL,
    darwin: [{ ...command("c", "KeyC", "key"), shift: true }],
    linux: [{ ...controlShift("c", "KeyC", "code"), alt: true }],
  },
  {
    id: "copy-path",
    label: "Copy the path of the open file",
    ...USUAL,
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
    id: "open-file",
    label: "Open a file in a tab",
    ...USUAL,
    holdsTyping: true,
    darwin: [command("t", "KeyT", "key"), command("p", "KeyP", "key")],
    linux: [controlShift("t", "KeyT", "key"), controlShift("p", "KeyP", "key")],
  },
  {
    id: "reopen-tab",
    label: "Reopen the last closed tab",
    ...USUAL,
    darwin: [{ ...command("t", "KeyT", "key"), shift: true }],
    linux: [{ ...controlAlt("t", "KeyT", "key"), shift: true }],
  },
  {
    id: "next-tab",
    label: "Next tab",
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
    ...USUAL,
    darwin: DIGITS.map((digit) =>
      control(command(digit, `Digit${digit}`, "code")),
    ),
    linux: DIGITS.map((digit) => controlAlt(digit, `Digit${digit}`, "code")),
  },
  {
    id: "switch-view",
    label: "Switch the active tab between rendered and source",
    ...USUAL,
    darwin: [{ ...command("u", "KeyU", "code"), alt: true }],
    linux: null,
  },
  {
    id: "next-flow-step",
    label: "Next step of the flow",
    ...USUAL,
    darwin: [{ ...command("Enter", "Enter", "key"), alt: true }],
    linux: null,
  },
  {
    id: "toggle-flow-graph",
    label: "Open or close the flow graph",
    ...USUAL,
    darwin: [{ ...command("g", "KeyG", "code"), alt: true }],
    linux: null,
  },
  {
    id: "close",
    label: "Close, or go back",
    ...USUAL,
    route: "page",
    darwin: [{ ...command("Escape", "Escape", "key"), meta: false }],
    linux: null,
  },
  {
    id: "confirm",
    label: "Confirm (except in the terminal)",
    ...USUAL,
    route: "local",
    darwin: [command("Enter", "Enter", "key")],
    linux: null,
  },
  {
    id: "copy-in-terminal",
    label: "Copy the selection in the terminal",
    ...USUAL,
    route: "local",
    darwin: [],
    linux: [controlShift("c", "KeyC", "key")],
  },
  {
    id: "paste-in-terminal",
    label: "Paste in the terminal",
    ...USUAL,
    route: "local",
    darwin: [],
    linux: [controlShift("v", "KeyV", "key")],
  },
  {
    id: "mark-unread",
    label: "Mark as unread",
    ...USUAL,
    route: "local",
    darwin: [{ ...command("u", "KeyU", "key"), meta: false }],
    linux: null,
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
