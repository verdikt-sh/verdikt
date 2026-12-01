import type { ElectronApplication, Locator, Page } from "@playwright/test";

import { terminalScreen } from "./terminal-screen.js";

const HOVER_BEFORE_CLICK_MS = 500;

export type ClickModifier = "Meta" | "Control";

export const OPENING_MODIFIER: ClickModifier =
  process.platform === "darwin" ? "Meta" : "Control";

export const OTHER_MODIFIER: ClickModifier =
  process.platform === "darwin" ? "Control" : "Meta";

export function linkCard(page: Page): Locator {
  return page.getByRole("tooltip");
}

export function linkUnderMouse(page: Page): Locator {
  return page.locator(".xterm-screen.xterm-cursor-pointer");
}

export async function hoverLink(
  page: Page,
  row: string | RegExp,
): Promise<void> {
  const box = await terminalScreen(page)
    .locator(":scope > div", { hasText: row })
    .last()
    .boundingBox();
  if (box === null) {
    throw new Error("the link is not on the screen");
  }
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
}

export async function clickHoveredLink(
  page: Page,
  modifier?: ClickModifier,
): Promise<void> {
  await page.waitForTimeout(HOVER_BEFORE_CLICK_MS);
  if (modifier !== undefined) {
    await page.keyboard.down(modifier);
  }
  await page.mouse.down();
  await page.mouse.up();
  if (modifier !== undefined) {
    await page.keyboard.up(modifier);
  }
}

export async function stubOpenExternal(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Reflect.set(globalThis, "verdiktOpened", opened);
    shell.openExternal = async (url: string) => {
      opened.push(url);
    };
  });
}

export function openedExternally(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(
    () => Reflect.get(globalThis, "verdiktOpened") as string[],
  );
}
