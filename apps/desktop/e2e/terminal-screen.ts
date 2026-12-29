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
  const terminal = page.locator(".xterm", { has: terminalScreen(page) });
  await terminal.click();
  await expect(terminal.locator(".xterm-helper-textarea")).toBeFocused();
}
