import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { type ElectronApplication, expect, type Page } from "@playwright/test";

import { createGitRepo, git } from "./git-repo.js";
import {
  addGitRepository,
  openNewTask,
  openTaskWork,
  submitSession,
} from "./new-task-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

export type CreatedTask = {
  repo: string;
  taskId: string;
  sessionId: string;
  worktree: string;
  taskFolder: string;
};

const repos: string[] = [];

function newRepo(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-")));
  repos.push(folder);
  const name =
    repos.length === 1 ? "platform" : `platform-${String(repos.length)}`;
  return createGitRepo(join(folder, name));
}

function worktreeOf(repo: string, taskId: string): string {
  const blocks = git(repo, "worktree", "list", "--porcelain").split("\n\n");
  const block = blocks.find((lines) =>
    lines.includes(`locked verdikt:${taskId}`),
  );
  return block?.split("\n")[0]?.replace(/^worktree /u, "") ?? "";
}

const LIST_FAILS_ON_A_WORKTREE_STILL_BEING_ADDED =
  /failed to read [^\n]*worktrees\/[^/\n]+\//u;

export function worktreeOnceAdded(repo: string, taskId: string): string {
  try {
    return worktreeOf(repo, taskId);
  } catch (error) {
    if (
      error instanceof Error &&
      LIST_FAILS_ON_A_WORKTREE_STILL_BEING_ADDED.test(error.message)
    ) {
      return "";
    }
    throw error;
  }
}

export async function createTask(
  app: ElectronApplication,
  page: Page,
  prompt: string,
  { repo: added }: { repo?: string } = {},
): Promise<CreatedTask> {
  await openNewTask(app, page);
  const repo = added ?? newRepo();
  if (added === undefined) {
    await addGitRepository(app, page, repo);
  } else {
    await expect(
      page.getByRole("button", { name: `Repository: ${basename(repo)}` }),
    ).toBeVisible();
  }
  const { taskId, sessionId } = await submitSession(page, prompt);
  await openTaskWork(page, taskId);
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(repo, taskId);
      return worktree;
    })
    .not.toBe("");
  const taskFolder = join(worktree, ".verdikt", "tasks", basename(worktree));
  await expect.poll(() => existsSync(join(taskFolder, "task.md"))).toBe(true);
  return { repo, taskId, sessionId, worktree, taskFolder };
}

export async function openTaskShell(
  app: ElectronApplication,
  page: Page,
): Promise<CreatedTask> {
  const created = await createTask(app, page, "Echo what I type");
  await expect(page).toHaveURL(
    new RegExp(`/tasks/${created.taskId}/work$`, "u"),
  );
  await expectTerminalText(page, "fake claude");
  return created;
}

export async function goBackTo(page: Page, url: string): Promise<void> {
  for (let step = 0; step < 5 && page.url() !== url; step += 1) {
    await page.goBack();
  }
  expect(page.url()).toBe(url);
}

export function cleanCreatedTasks(): void {
  for (const folder of repos.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
}
