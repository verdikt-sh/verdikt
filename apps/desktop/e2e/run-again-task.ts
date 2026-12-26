import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { worktreeOnceAdded } from "./created-task.js";
import { git } from "./git-repo.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";

const TASK_PAGE = /\/tasks\/([\w-]+)$/u;

export type Remote = { root: string; origin: string };

export type Launched = Remote & {
  taskId: string;
  worktree: string;
  branch: string;
};

export function put(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, { mode: 0o755 });
  }
}

export function filesIn(worktree: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(worktree, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== ".git")
      .map((entry): [string, string] => {
        const file = join(entry.parentPath, entry.name);
        return [file.slice(worktree.length + 1), readFileSync(file, "utf8")];
      })
      .toSorted(([one], [other]) => one.localeCompare(other)),
  );
}

export function stateOf({ root, worktree }: Launched) {
  return {
    files: filesIn(worktree),
    branch: git(worktree, "branch", "--show-current"),
    index: git(worktree, "ls-files", "--stage"),
    status: git(worktree, "status", "--porcelain", "--untracked-files=all"),
    branches: git(root, "for-each-ref", "refs/heads"),
  };
}

export function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

export function runRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 2, name });
}

export function startButton(page: Page, number: number): Locator {
  return page
    .getByRole("dialog")
    .getByRole("button", { name: `Start run ${String(number)}` });
}

async function resize(app: ElectronApplication, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, to) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(to, 820);
  }, width);
}

export async function shots(
  app: ElectronApplication,
  page: Page,
  name: string,
): Promise<void> {
  const shot = async (look: string): Promise<void> => {
    await page.evaluate(async () => {
      const moving = (): Animation[] =>
        document
          .getAnimations()
          .filter(
            ({ effect }) => effect?.getComputedTiming().endTime !== Infinity,
          );
      for (let still = 0; still < 5; still += 1) {
        await new Promise((painted) => requestAnimationFrame(painted));
        const left = moving();
        if (left.length > 0) {
          still = 0;
          await Promise.allSettled(left.map(({ finished }) => finished));
        }
      }
    });
    await page.screenshot({
      path: test.info().outputPath("shots", `${name}-${look}.png`),
    });
  };
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await shot(scheme);
  }
  await resize(app, 800);
  await shot("narrow");
  await resize(app, 1280);
}

export async function launched(
  app: ElectronApplication,
  page: Page,
  { remote, text }: { remote: Remote; text: string },
): Promise<Launched> {
  await resize(app, 1280);
  await openNewTask(app, page);
  await addGitRepository(app, page, remote.root);
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.getByRole("button", { name: "Trust and start" }).click();
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/(?:runs|sessions)\//u);
  const taskId = /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(remote.root, taskId);
      return worktree;
    })
    .not.toBe("");
  const branch = git(worktree, "branch", "--show-current");
  return { ...remote, taskId, worktree, branch };
}

export async function openAgain(page: Page): Promise<Locator> {
  await flowStrip(page).getByRole("button", { name: "Flow actions" }).click();
  return modifiedChosen(page);
}

export async function openAgainFromTheRow(page: Page): Promise<Locator> {
  await runRow(page, /^Flow \//u)
    .getByText(/^Flow \//u)
    .click({ button: "right" });
  return modifiedChosen(page);
}

async function modifiedChosen(page: Page): Promise<Locator> {
  const item = page.getByRole("menuitem", {
    name: /^Run again with the modified flow/u,
  });
  await expect(item).toBeEnabled();
  await item.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("listitem").first()).toBeVisible();
  return dialog;
}

export async function startedAgain(
  page: Page,
  { number, trusting }: { number: number; trusting: boolean },
): Promise<void> {
  await startButton(page, number).click();
  if (trusting) {
    await page.getByRole("button", { name: "Trust and start" }).click();
  }
  await expect(
    runRow(page, new RegExp(`run ${String(number)}`, "u")),
  ).toBeVisible({ timeout: 60_000 });
}

export async function openTaskPage(page: Page, taskId: string): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}`, "u"));
  if (!TASK_PAGE.test(page.url())) {
    await page.goto(page.url().replace(/(\/tasks\/[\w-]+).*$/u, "$1"));
  }
}

export async function archiveTask(page: Page): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 })
    .first()
    .click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Archive/u })
    .click();
}

export async function restoreTask(page: Page, title: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await page
    .getByRole("list", { name: "Archived" })
    .getByRole("listitem")
    .filter({ hasText: title })
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Task restored" }),
  ).toContainText("Worktree back at", { timeout: 60_000 });
}
