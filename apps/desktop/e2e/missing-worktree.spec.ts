import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { hardKill } from "@repo/host/test/process-probe";

import { cleanCreatedTasks } from "./created-task.js";
import { agentPids, fakeClaudeState } from "./fake-claude.js";
import { git } from "./git-repo.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskWork,
  submitSession,
} from "./new-task-screen.js";
import { repoWithLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  sessionRow,
  worktreeOf,
} from "./session-screen.js";

const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const BRANCH = `verdikt/${SLUG}`;
const SHOWN_WORKTREE = `~/Verdikt/worktrees/platform/${SLUG}`;
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const RESTORES_A_WORKTREE = 180_000;
const LAUNCH = ["#!/bin/sh", "sleep 2", "echo ready", ""].join("\n");
const PATH_WITHOUT_CLAUDE = "/usr/bin:/bin:/usr/sbin:/sbin";
const NO_CLAUDE = "Needs Claude Code, which is not installed on this device.";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  hardKill(agentPids(fakeClaudeState()));
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
});

type Gone = {
  taskId: string;
  sessionId: string;
  worktree: string;
  conversation: string;
  repo: string;
};

function resumes(conversation: string): number {
  return claudeStarts().filter(
    ({ args }) => argumentAfter(args, "--resume") === conversation,
  ).length;
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function taskView(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function taskRow(page: Page, name: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name, exact: true });
}

async function openTaskView(page: Page, taskId: string): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 })
    .filter({ hasText: TITLE })
    .click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
}

function missingScreen(page: Page): Locator {
  return page.getByRole("alert", { name: "Missing worktree" });
}

function entryOf(repo: string, worktree: string): string {
  return (
    git(repo, "worktree", "list", "--porcelain")
      .split("\n\n")
      .find((block) => block.startsWith(`worktree ${worktree}\n`)) ?? ""
  );
}

function otherEntries(repo: string, worktree: string): string[] {
  return git(repo, "worktree", "list", "--porcelain")
    .split("\n\n")
    .filter((block) => !block.startsWith(`worktree ${worktree}\n`));
}

function anotherDeletedWorktree(repo: string): void {
  const elsewhere = join(dirname(repo), "elsewhere");
  git(repo, "worktree", "add", "-b", "elsewhere", elsewhere);
  rmSync(elsewhere, { recursive: true, force: true });
}

async function taskWithoutItsWorktree(
  app: ElectronApplication,
  page: Page,
): Promise<Gone> {
  const platform = repoWithLaunch(LAUNCH);
  scratch.push(platform);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  const { taskId, sessionId } = await submitSession(page, TITLE);
  await page.getByRole("button", { name: /Trust and run/u }).click();
  const conversation = argumentAfter(
    (await nextClaudeStart(0)).args,
    "--session-id",
  );
  const worktree = await worktreeOf(app, SLUG);
  await expect
    .poll(() =>
      existsSync(join(worktree, ".verdikt", "tasks", SLUG, "task.md")),
    )
    .toBe(true);

  rmSync(worktree, { recursive: true, force: true });

  expect(entryOf(platform.root, worktree)).not.toBe("");
  return { taskId, sessionId, worktree, conversation, repo: platform.root };
}

async function leaveAndReopen(page: Page, taskId: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await openTaskWork(page, taskId);
}

test("a worktree deleted outside Verdikt shows on the task, and Restore recreates it at the same path from its branch", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const gone = await taskWithoutItsWorktree(app, page);
      anotherDeletedWorktree(gone.repo);
      const others = otherEntries(gone.repo, gone.worktree);

      await leaveAndReopen(page, gone.taskId);

      const missing = missingScreen(page);
      await expect(missing).toContainText(
        "The worktree of this task is missing",
      );
      await expect(missing).toContainText(
        "The folder was deleted or moved outside Verdikt. Restore recreates it at the same path from its branch, puts the documents back, runs launch and resumes the conversation.",
      );
      await expect(missing).toContainText(SHOWN_WORKTREE);
      await expect(missing).toContainText("Not found");
      await expect(missing).toContainText(BRANCH);
      await expect(missing).toContainText("Kept, with its commits");
      await expect(missing).toContainText(
        "Uncommitted changes that were in it are not brought back.",
      );

      await missing.getByRole("button", { name: "Restore" }).click();

      const restoring = page.getByRole("status", { name: "Restoring" });
      await expect(restoring).toContainText("Restoring the worktree");
      await expect(restoring.getByRole("listitem")).toHaveCount(4);
      await expect(toast(page, "Task restored")).toContainText(
        `Worktree back at ${SHOWN_WORKTREE}`,
        { timeout: 60_000 },
      );
      await expect(page).toHaveURL(
        new RegExp(`/tasks/${gone.taskId}/sessions/${gone.sessionId}$`, "u"),
      );
      expect(existsSync(gone.worktree)).toBe(true);
      const entry = entryOf(gone.repo, gone.worktree);
      expect(entry).toContain(`branch refs/heads/${BRANCH}`);
      expect(entry).toContain(`locked verdikt:${gone.taskId}`);
      expect(otherEntries(gone.repo, gone.worktree)).toEqual(others);
      expect(
        readFileSync(
          join(gone.worktree, ".verdikt", "tasks", SLUG, "task.md"),
          "utf8",
        ),
      ).not.toBe("");
      await expect.poll(() => resumes(gone.conversation)).toBe(1);
      await expect(missingScreen(page)).toHaveCount(0);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a worktree deleted with its branch starts a new worktree on the base", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const gone = await taskWithoutItsWorktree(app, page);
      git(gone.repo, "update-ref", "-d", `refs/heads/${BRANCH}`);

      await leaveAndReopen(page, gone.taskId);

      const missing = missingScreen(page);
      await expect(missing).toContainText(
        "The worktree and its branch are gone",
      );
      await expect(missing).toContainText("Deleted");
      await expect(missing).toContainText(
        "Commits that were only on the deleted branch are not brought back.",
      );

      await missing
        .getByRole("button", { name: "New worktree on main" })
        .click();

      const restoring = page.getByRole("status", { name: "Restoring" });
      await expect(restoring).toContainText("Starting from main");
      await expect(restoring).toContainText(
        /Creating a new worktree|New worktree created/u,
      );
      await expect(toast(page, "Task restored")).toContainText(
        `Worktree back at ${SHOWN_WORKTREE}`,
        { timeout: 60_000 },
      );
      expect(existsSync(gone.worktree)).toBe(true);
      expect(entryOf(gone.repo, gone.worktree)).toContain(
        `locked verdikt:${gone.taskId}`,
      );
      expect(git(gone.repo, "rev-parse", `refs/heads/${BRANCH}`)).toBe(
        git(gone.repo, "rev-parse", "refs/heads/main"),
      );
      await expect.poll(() => resumes(gone.conversation)).toBe(1);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a session of a task whose worktree is missing shows the missing worktree in place of its terminal", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const gone = await taskWithoutItsWorktree(app, page);
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Archived" })
        .click();

      await sessionRow(page, TITLE).click();

      await expect(page).toHaveURL(
        new RegExp(`/tasks/${gone.taskId}/sessions/${gone.sessionId}$`, "u"),
      );
      const missing = missingScreen(page);
      await expect(missing).toContainText(
        "The worktree of this task is missing",
      );
      await expect(
        missing.getByRole("button", { name: "Restore" }),
      ).toBeVisible();
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a session that stays open shows the missing worktree once its folder leaves the disk, and leaves it once the folder is back, without being opened again", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const gone = await taskWithoutItsWorktree(app, page);

      await expect(page).toHaveURL(
        new RegExp(`/tasks/${gone.taskId}/sessions/${gone.sessionId}$`, "u"),
      );
      await expect(missingScreen(page)).toContainText(
        "The worktree of this task is missing",
      );

      mkdirSync(gone.worktree);

      await expect(missingScreen(page)).toHaveCount(0);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("the task view says the worktree is missing in place of its switch, dims the task in the sidebar, and restores it", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const gone = await taskWithoutItsWorktree(app, page);

      await openTaskView(page, gone.taskId);

      const view = taskView(page);
      await expect(view).toContainText("Worktree missing");
      const restore = view.getByRole("button", { name: "Restore" });
      await expect(restore).toBeVisible();
      const meta = view
        .locator("div")
        .filter({ has: page.getByText(BRANCH, { exact: true }) })
        .last();
      await expect(meta).toContainText("Worktree missing");
      await expect(meta.getByText("On", { exact: true })).toHaveCount(0);
      await expect(
        view.getByRole("button", { name: "Turn off", exact: true }),
      ).toHaveCount(0);
      await expect(taskRow(page, `${TITLE}, off`)).toHaveAttribute(
        "data-off",
        "true",
      );

      await restore.click();

      await expect(page).toHaveURL(
        new RegExp(`/tasks/${gone.taskId}/sessions/${gone.sessionId}$`, "u"),
      );
      await expect(
        page.getByRole("status", { name: "Restoring" }),
      ).toContainText("Restoring the worktree");
      await expect(toast(page, "Task restored")).toContainText(
        `Worktree back at ${SHOWN_WORKTREE}`,
        { timeout: 60_000 },
      );
      expect(existsSync(gone.worktree)).toBe(true);
      await expect(taskRow(page, TITLE)).not.toHaveAttribute("data-off");
    },
    KEEPS_A_CONVERSATION,
  );
});

test("without Claude Code the task view greys Restore out with the reason and restores nothing", async () => {
  test.setTimeout(RESTORES_A_WORKTREE);
  const userData = test.info().outputPath("user-data");
  let taskId = "";

  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    ({ taskId } = await taskWithoutItsWorktree(app, page));
  });

  await withApp(
    userData,
    async (app) => {
      const page = await watchHostCalls(app);
      await openTaskView(page, taskId);

      const restore = taskView(page).getByRole("button", { name: "Restore" });
      await expect(taskView(page)).toContainText("Worktree missing");
      await expect(restore).toHaveAttribute("aria-disabled", "true");
      await restore.focus();
      await expect(
        page.locator('[role="tooltip"]:not([data-state="closed"])'),
      ).toHaveText(NO_CLAUDE);

      await restore.click({ force: true });

      await expect(restore).toBeVisible();
      const restores = (await hostCalls(page)).filter(
        (call) => call.procedure === "task.restoreWorktree",
      );
      expect(restores).toEqual([]);
    },
    { env: { PATH: PATH_WITHOUT_CLAUDE } },
  );
});
