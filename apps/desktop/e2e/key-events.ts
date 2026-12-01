import type { ElectronApplication, Page } from "@playwright/test";
import {
  bindingsOn,
  SHORTCUTS,
  type ShortcutBinding,
  type ShortcutId,
} from "@repo/sdk/electron-bridge";

export type Modifier = "meta" | "alt" | "shift" | "control" | "isautorepeat";

export type KeyEvent = {
  type: "keyDown" | "char" | "keyUp";
  keyCode: string;
  modifiers: Modifier[];
};

export function sendKeys(
  app: ElectronApplication,
  events: KeyEvent[],
): Promise<void> {
  return app.evaluate(({ BrowserWindow }, sent) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    for (const event of sent) {
      contents?.sendInputEvent(event);
    }
  }, events);
}

export function chord(keyCode: string, modifiers: Modifier[]): KeyEvent[] {
  return [
    { type: "keyDown", keyCode, modifiers },
    { type: "keyUp", keyCode, modifiers },
  ];
}

function modifiersOf(binding: ShortcutBinding): Modifier[] {
  return [
    ...(binding.meta ? ["meta" as const] : []),
    ...(binding.ctrl ? ["control" as const] : []),
    ...(binding.alt ? ["alt" as const] : []),
    ...(binding.shift ? ["shift" as const] : []),
  ];
}

function keyCodeOf(binding: ShortcutBinding): string {
  return binding.shift && /^[a-z]$/u.test(binding.key)
    ? binding.key.toUpperCase()
    : binding.key;
}

export function shortcut(id: ShortcutId, index = 0): KeyEvent[] {
  const entry = SHORTCUTS.find((candidate) => candidate.id === id);
  const binding =
    entry === undefined
      ? undefined
      : bindingsOn(entry, process.platform)[index];
  if (binding === undefined) {
    throw new Error(
      `${id} has no chord ${String(index)} on ${process.platform}`,
    );
  }
  return chord(keyCodeOf(binding), modifiersOf(binding));
}

export function heldShortcut(id: ShortcutId, repeats: number): KeyEvent[] {
  const [down, up] = shortcut(id);
  if (down === undefined || up === undefined) {
    throw new Error(`${id} gave no chord`);
  }
  return [
    down,
    ...Array.from({ length: repeats }, () => ({
      ...down,
      modifiers: [...down.modifiers, "isautorepeat" as const],
    })),
    up,
  ];
}

export async function countPageKeys(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "__seenKeys", seen);
    for (const type of ["keydown", "keyup"]) {
      window.addEventListener(
        type,
        (event) => {
          if (event instanceof KeyboardEvent) {
            seen.push(
              `${event.type}:${event.ctrlKey ? "ctrl+" : ""}${event.metaKey ? "meta+" : ""}${event.code}`,
            );
          }
        },
        { capture: true },
      );
    }
  });
}

export function pageKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "__seenKeys");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}
