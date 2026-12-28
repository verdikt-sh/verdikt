import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { sendKeys, shortcut } from "./key-events.js";

export { fakeClaude } from "./fake-claude.js";

export const NEW_TASK_URL = /\/new-task(?:\?(?:pick|flow|repo)=.*)?$/u;

const SESSION_URL =
  /\/tasks\/([0-9a-f-]{36})\/sessions\/([0-9a-f-]{36})(?:\?.*)?$/u;

export type SubmittedTask = { taskId: string; sessionId: string };
const scratch: string[] = [];

export function outsideAnyRepo(name: string): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-")));
  scratch.push(folder);
  return join(folder, name);
}

export function removeScratch(): void {
  for (const folder of scratch.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function pressWithCommand(
  app: ElectronApplication,
  keyCode: "n" | ",",
): Promise<void> {
  return sendKeys(app, shortcut(keyCode === "n" ? "new-task" : "settings"));
}

export function pressNewTask(app: ElectronApplication): Promise<void> {
  return pressWithCommand(app, "n");
}

export function pickFolderWith(
  app: ElectronApplication,
  folder: string,
): Promise<void> {
  return app.evaluate(({ dialog }, picked) => {
    Reflect.set(dialog, "showOpenDialog", () =>
      Promise.resolve({ canceled: false, filePaths: [picked] }),
    );
  }, folder);
}

export function heading(page: Page): Locator {
  return page.getByRole("heading", { name: "What are we working on?" });
}

export function prompt(page: Page): Locator {
  return page.getByRole("textbox", { name: "Prompt" });
}

export function continueWithoutFlow(page: Page): Locator {
  return page.getByRole("link", { name: /^Continue without a flow/u });
}

export function flowOption(page: Page, name: string): Locator {
  return page
    .getByRole("listbox", { name: "Flows" })
    .getByRole("option", { name: new RegExp(`^${name}`, "u") });
}

export async function choose(
  page: Page,
  menu: string,
  name: RegExp,
): Promise<void> {
  await menuButton(page, menu).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

export async function chooseFlowsFrom(page: Page, name: RegExp): Promise<void> {
  await choose(page, "Flows from", name);
}

export function menuButton(page: Page, label: string): Locator {
  return page.getByRole("button", { name: new RegExp(`^${label}: `, "u") });
}

export function branchField(page: Page): Locator {
  return page.getByRole("combobox", { name: "Find a branch" });
}

export function branchOption(page: Page, name: string): Locator {
  return page
    .getByRole("listbox", { name: "Branches" })
    .getByRole("option", { name: new RegExp(`^${name}`, "u") });
}

export async function openBranches(page: Page, menu: string): Promise<void> {
  await menuButton(page, menu).click();
  await page.getByRole("menuitem", { name: /^Start from/u }).click();
  await expect(branchField(page)).toBeFocused();
}

export async function chooseBranch(page: Page, name: string): Promise<void> {
  await openBranches(page, "Flows from");
  await branchOption(page, name).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

export function newTaskLink(page: Page): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "New task" });
}

export async function openNewTask(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await expect(newTaskLink(page)).toBeVisible();
  await pressNewTask(app);
  await expect(heading(page)).toBeVisible();
  await flowOption(page, "No flow").click();
  await continueWithoutFlow(page).click();
  await expect(prompt(page)).toBeFocused();
}

export async function addRepository(
  app: ElectronApplication,
  page: Page,
  folder: string,
): Promise<void> {
  await pickFolderWith(app, folder);
  const repository = page.getByRole("button", { name: /^Repository: / });
  await repository.click();
  await page.getByRole("menuitem", { name: "Add a repository…" }).click();
  await expect(repository).toBeFocused();
}

export async function addGitRepository(
  app: ElectronApplication,
  page: Page,
  folder: string,
): Promise<void> {
  await addRepository(app, page, folder);
  await expect(
    page.getByRole("button", { name: `Repository: ${basename(folder)}` }),
  ).toBeVisible();
}

export async function expectFolds(area: Locator, text: Locator): Promise<void> {
  const heightOf = async () => (await text.boundingBox())?.height ?? 0;
  const folded = await heightOf();
  await area.getByRole("button", { name: "Show more" }).click();
  await expect.poll(heightOf).toBeGreaterThan(folded);
  await area.getByRole("button", { name: "Show less" }).click();
  await expect.poll(heightOf).toBe(folded);
}

async function expectComposerGone(page: Page): Promise<void> {
  await expect(prompt(page)).toHaveCount(0);
}

export function startQuestion(page: Page): Locator {
  return page.getByRole("dialog", { name: /^Run the .* of this task\?$/u });
}

export async function trustAndStart(page: Page): Promise<void> {
  await startQuestion(page)
    .getByRole("button", { name: "Trust and start" })
    .click();
}

export async function submitSession(
  page: Page,
  text: string,
  { trusting = false }: { trusting?: boolean } = {},
): Promise<SubmittedTask> {
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
  if (trusting) await trustAndStart(page);
  await expect(page).toHaveURL(SESSION_URL);
  await expectComposerGone(page);
  const [, taskId = "", sessionId = ""] = SESSION_URL.exec(page.url()) ?? [];
  return { taskId, sessionId };
}

async function pushPath(page: Page, path: string): Promise<void> {
  await page.evaluate((target) => {
    const state: unknown = window.history.state;
    const index = Number(Reflect.get(Object(state), "__TSR_index") ?? 0) + 1;
    const key = Math.random().toString(36).slice(2);
    window.history.pushState(
      { __TSR_index: index, key, __TSR_key: key },
      "",
      target,
    );
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: window.history.state }),
    );
  }, path);
}

export async function openTaskWork(page: Page, taskId: string): Promise<void> {
  await pushPath(page, `/tasks/${taskId}/work`);
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}/work$`, "u"));
}

export async function openTaskView(page: Page, taskId: string): Promise<void> {
  await pushPath(page, `/tasks/${taskId}`);
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
}

export async function submitTask(
  page: Page,
  text: string,
  options: { trusting?: boolean } = {},
): Promise<string> {
  const { taskId } = await submitSession(page, text, options);
  await openTaskWork(page, taskId);
  return taskId;
}

export async function scanBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator("html.dark")).toHaveCount(
      scheme === "dark" ? 1 : 0,
    );
    await expectNoAccessibilityViolations(page, { electron: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}
