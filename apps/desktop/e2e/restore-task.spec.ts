import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  worktreeOf,
} from "./session-screen.js";

const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const SHOWN_WORKTREE = `~/Verdikt/worktrees/platform/${SLUG}`;
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const RESTORES_A_TASK = 180_000;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  hardKill(agentPids(fakeClaudeState()));
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
});

type Archived = {
  taskId: string;
  sessionId: string;
  worktree: string;
  conversation: string;
  ports: string;
  repo: string;
  documents: Record<string, string>;
};

function launchMarking(marker: string): string {
  return [
    "#!/bin/sh",
    `echo "$VERDIKT_PORT" >> '${marker}'`,
    "echo ready",
    "",
  ].join("\n");
}

function linesOf(file: string): string[] {
  return existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean)
    : [];
}

function documentsIn(worktree: string): Record<string, string> {
  const folder = join(worktree, ".verdikt", "tasks", SLUG);
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry): [string, string] => {
        const file = join(entry.parentPath, entry.name);
        return [file.slice(folder.length + 1), readFileSync(file, "utf8")];
      })
      .toSorted(([left], [right]) => left.localeCompare(right)),
  );
}

function taskRow(page: Page, title: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: title, exact: true });
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function resumes(conversation: string): number {
  return claudeStarts().filter(
    ({ args }) => argumentAfter(args, "--resume") === conversation,
  ).length;
}

async function archivedTask(
  app: ElectronApplication,
  page: Page,
): Promise<Archived> {
  const ports = test.info().outputPath("ports");
  const platform = repoWithLaunch(launchMarking(ports));
  scratch.push(platform);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  const { taskId, sessionId } = await submitSession(page, TITLE, {
    trusting: true,
  });
  const conversation = argumentAfter(
    (await nextClaudeStart(0)).args,
    "--session-id",
  );
  await expect.poll(() => linesOf(ports)).toHaveLength(1);
  const worktree = await worktreeOf(app, SLUG);
  const documents = join(worktree, ".verdikt", "tasks", SLUG, "task.md");
  await expect.poll(() => existsSync(documents)).toBe(true);
  writeFileSync(
    join(worktree, ".verdikt", "tasks", SLUG, "plan.md"),
    "# Plan\n\nCheck the session cookie.\n",
  );
  const kept = documentsIn(worktree);

  await taskRow(page, TITLE).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  const dialog = page.getByRole("dialog", { name: `Archive task “${TITLE}”?` });
  await dialog.getByRole("button", { name: /^Archive/u }).click();
  await expect(taskRow(page, TITLE)).toHaveCount(0);
  return {
    taskId,
    sessionId,
    worktree,
    conversation,
    ports,
    repo: platform.root,
    documents: kept,
  };
}

async function expectRestored(page: Page, archived: Archived): Promise<void> {
  await expect(page).toHaveURL(
    new RegExp(
      `/tasks/${archived.taskId}/sessions/${archived.sessionId}$`,
      "u",
    ),
  );
  await expect(
    page.getByRole("tree", { name: "Tasks" }).getByRole("treeitem", {
      level: 1,
    }),
  ).toHaveText([TITLE]);
  await expect(toast(page, "Task restored")).toContainText(
    `Worktree back at ${SHOWN_WORKTREE}`,
    { timeout: 60_000 },
  );
  expect(existsSync(archived.worktree)).toBe(true);
  expect(git(archived.repo, "worktree", "list")).toContain(archived.worktree);
  expect(Object.keys(archived.documents)).toEqual(["plan.md", "task.md"]);
  const restored = documentsIn(archived.worktree);
  expect(Object.keys(restored)).toEqual(Object.keys(archived.documents));
  expect(restored["plan.md"]).toBe(archived.documents["plan.md"]);
  const ports = linesOf(archived.ports);
  expect(ports).toHaveLength(2);
  expect(ports[1]).toBe(ports[0]);
  await expect.poll(() => resumes(archived.conversation)).toBe(1);
}

async function openArchived(
  page: Page,
  { worktree }: Archived,
): Promise<Locator> {
  await expect.poll(() => existsSync(worktree)).toBe(false);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  return page
    .getByRole("list", { name: "Archived" })
    .getByRole("listitem")
    .filter({ hasText: TITLE });
}

test("Restore recreates the worktree at the same path, puts back the documents, runs launch and resumes the conversation", async () => {
  test.setTimeout(RESTORES_A_TASK);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const archived = await archivedTask(app, page);
      const row = await openArchived(page, archived);

      await row.getByRole("button", { name: "Restore" }).click();

      await expectRestored(page, archived);
      await expect(row).toHaveCount(0);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a double click on Restore restores the task once", async () => {
  test.setTimeout(RESTORES_A_TASK);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const archived = await archivedTask(app, page);
      const row = await openArchived(page, archived);

      await row.getByRole("button", { name: "Restore" }).dblclick();

      await expectRestored(page, archived);
      expect(resumes(archived.conversation)).toBe(1);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("Undo on the Task archived toast restores the task", async () => {
  test.setTimeout(RESTORES_A_TASK);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const archived = await archivedTask(app, page);

      await toast(page, "Task archived")
        .getByRole("button", { name: "Undo" })
        .click();

      await expectRestored(page, archived);
    },
    KEEPS_A_CONVERSATION,
  );
});
