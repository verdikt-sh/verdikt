import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { sidebarTaskRow } from "./sidebar-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const NEEDS_YOU =
  /^(?:Needs you|Session failed|(?:.+ · )?\d+ sessions? needs? you)$/u;

const STATUS_LABEL = /^(?:Working|Unread|Needs input|Failed)$/u;
const TASK_VIEW = /\/tasks\/[^/?#]+(?:[?#].*)?$/u;

export function taskRow(page: Page, title: string): Locator {
  return sidebarTaskRow(page, title);
}

export async function showTaskView(page: Page, title: string): Promise<void> {
  const row = taskRow(page, title);
  await row.click();
  const shown = row.and(page.locator('[aria-selected="true"]'));
  const openTask = page.getByTitle(`Open the task: ${title}`, { exact: true });
  const sessions = page.getByRole("region", { name: "Sessions" });
  await expect(shown.or(openTask).first()).toBeVisible();
  let viaTitle = false;
  await expect(async () => {
    const onTaskView =
      TASK_VIEW.test(page.url()) &&
      (await shown.isVisible()) &&
      (await sessions.isVisible());
    if (!onTaskView) {
      viaTitle = true;
      await openTask.click({ timeout: 2000 });
    }
    await expect(page).toHaveURL(TASK_VIEW, { timeout: 2000 });
    await expect(shown).toBeVisible({ timeout: 2000 });
    await expect(sessions).toBeVisible({ timeout: 2000 });
  }).toPass();
  if (viaTitle) await page.getByRole("tree", { name: "Tasks" }).focus();
}

export function taskNeedsYou(page: Page, title: string): Locator {
  return taskRow(page, title).getByRole("img", {
    name: NEEDS_YOU,
  });
}

export function glyphOf(place: Locator): Locator {
  return place.getByRole("img", { name: STATUS_LABEL });
}

export function headerGlyph(page: Page): Locator {
  return glyphOf(page.getByRole("banner"));
}

export function markUnreadItem(page: Page): Locator {
  return page
    .getByRole("menu")
    .getByRole("menuitem", { name: /^Mark as unread/u });
}

async function hookedCount(page: Page, event: string): Promise<number> {
  const text = (await terminalScreen(page).textContent()) ?? "";
  return text.split(`hooked:${event}:200`).length - 1;
}

async function typeAndWait(
  page: Page,
  typed: { line: string; event: string },
): Promise<void> {
  const before = await hookedCount(page, typed.event);
  await page.keyboard.type(typed.line);
  await page.keyboard.press("Enter");
  await expect
    .poll(() => hookedCount(page, typed.event))
    .toBeGreaterThan(before);
}

export async function typeHook(
  page: Page,
  event: string,
  fields: Record<string, unknown> | null = null,
): Promise<void> {
  const line =
    fields === null
      ? `hook ${event}`
      : `hook ${event} ${JSON.stringify(fields)}`;
  await typeAndWait(page, { line, event });
}

export async function typeBigHook(
  page: Page,
  hook: { event: string; bytes: number },
): Promise<void> {
  await typeAndWait(page, {
    line: `hook-big ${hook.event} ${String(hook.bytes)}`,
    event: hook.event,
  });
}

export async function typeWorkflowStart(
  page: Page,
  workflow: { runId: string; phases: string },
): Promise<void> {
  await page.keyboard.type(
    `workflow-start ${workflow.runId} ${workflow.phases}`,
  );
  await page.keyboard.press("Enter");
  await expect(terminalScreen(page)).toContainText(
    `workflow-started:${workflow.runId}`,
  );
}

export async function typeWorkflowEnd(
  page: Page,
  workflow: { runId: string; result: string | null },
): Promise<void> {
  const result = workflow.result === null ? "" : ` ${workflow.result}`;
  await page.keyboard.type(`workflow-end ${workflow.runId}${result}`);
  await page.keyboard.press("Enter");
}

export async function typeCrash(page: Page): Promise<void> {
  await page.keyboard.type("crash");
  await page.keyboard.press("Enter");
}

export async function leaveTheApp(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
  });
}

export async function comeBackToTheApp(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
  });
}

export async function startHookedSession(
  app: ElectronApplication,
  page: Page,
  title: string,
  options: { timeout?: number } = {},
): Promise<ScriptRepo> {
  const platform = repoWithoutLaunch();
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, title);
  await expectTerminalText(page, "fake claude", options);
  await comeBackToTheApp(page);
  return platform;
}

export async function addHookedSession(
  page: Page,
  title: string,
): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 2, name: "New session" })
    .click();
  await submitSession(page, title);
  await expectTerminalText(page, "fake claude");
}

export function quitDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Quit Verdikt" });
}

export function closeDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Close the window" });
}

export async function askToCloseTheWindow(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.close();
  });
}

export async function askToQuit(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.quit();
  });
}
