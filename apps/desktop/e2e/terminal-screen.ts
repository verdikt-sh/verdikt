import { expect, type Locator, type Page } from "@playwright/test";

export function terminalScreen(page: Page): Locator {
  return page.locator(".xterm-accessibility-tree");
}

export async function expectTerminalText(
  page: Page,
  text: string,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect(terminalScreen(page)).toContainText(text, options);
}

export async function focusTerminal(page: Page): Promise<void> {
  await page.locator(".xterm", { has: terminalScreen(page) }).click();
  await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
}
