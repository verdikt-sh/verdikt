import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  createCommentThreads,
  installHostClientProbe,
  probedDocumentPath,
} from "./host-client-probe.js";
import { reader, taskPanel } from "./reader-screen.js";
import { sessionTerminal } from "./session-screen.js";

export const PARAGRAPHS = 400;

export function quoteOf(index: number): string {
  return `Paragraph ${index} reads`;
}

export function documentOf(rewritten: number): string {
  return [
    "# The long review",
    "",
    ...Array.from({ length: PARAGRAPHS }, (_, index) => [
      index < rewritten
        ? `Section ${index} now says something else about limits.`
        : `${quoteOf(index)} on about limits and keys.`,
      "",
    ]).flat(),
  ].join("\n");
}

export async function sizeWindowKeepingDeviceScale(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
}

function overlapBelow(card: Locator): Promise<number> {
  return card.evaluate((element) => {
    const row = element.closest<HTMLElement>("[data-index]");
    if (row === null) throw new Error("the card is not in a row");
    const next = row.parentElement?.querySelector(
      `[data-index="${Number(row.dataset.index) + 1}"]`,
    );
    if (next === null || next === undefined) return 0;
    return (
      row.getBoundingClientRect().bottom - next.getBoundingClientRect().top
    );
  });
}

export async function rowsPlacedBelow(card: Locator): Promise<void> {
  await expect.poll(() => overlapBelow(card)).toBeLessThanOrEqual(1);
}

export function selectedText(page: Page): Promise<string> {
  return page.evaluate(() => document.getSelection()?.toString() ?? "");
}

export function columnButton(page: Page): Locator {
  return taskPanel(page).getByRole("button", { name: "Comment column" });
}

export function commentColumn(page: Page): Locator {
  return taskPanel(page).getByRole("complementary", { name: "Comments" });
}

export function commentsButton(page: Page): Locator {
  return taskPanel(page).getByRole("button", { name: /^Comments, \d+ open$/u });
}

function commentsMenu(page: Page): Locator {
  return page.getByRole("dialog", { name: "Comments", exact: true });
}

export async function openCommentsMenu(page: Page): Promise<Locator> {
  await commentsButton(page).click();
  const menu = commentsMenu(page);
  await expect(menu).toBeVisible();
  return menu;
}

export async function askToDeleteComment(
  page: Page,
  { thread, index }: { thread: Locator; index: number },
): Promise<Locator> {
  await thread
    .getByRole("button", { name: "Comment actions" })
    .nth(index)
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this comment?" });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function openDocument(page: Page, name: string): Promise<Locator> {
  await taskPanel(page)
    .getByRole("list", { name: "Artifacts" })
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("link")
    .click();
  const shown = reader(page, name);
  await expect(shown.locator("[data-block] h1")).toBeVisible();
  return shown;
}

export function sessionScreen(page: Page): Locator {
  return sessionTerminal(page).locator(".xterm-accessibility-tree");
}

export async function focusSession(page: Page): Promise<void> {
  await sessionTerminal(page).locator(".xterm").click();
  await expect(
    sessionTerminal(page).locator(".xterm-helper-textarea"),
  ).toBeFocused();
}

export async function commentOnDocument(
  page: Page,
  { taskId, name, quotes }: { taskId: string; name: string; quotes: string[] },
): Promise<void> {
  await installHostClientProbe(page, test.info().outputPath("probe"));
  let path = "";
  await expect
    .poll(async () => {
      path = await probedDocumentPath(page, taskId, name).catch(() => "");
      return path;
    })
    .not.toBe("");
  await createCommentThreads(page, { taskId, path, quotes });
}
