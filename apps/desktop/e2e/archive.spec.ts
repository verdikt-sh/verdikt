import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { fakeClaudeState } from "./fake-claude.js";
import { git } from "./git-repo.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  NEW_TASK_URL,
  openNewTask,
  submitTask,
} from "./new-task-screen.js";
import { tab, taskDocumentRow, writeTaskDocument } from "./reader-screen.js";
import {
  commitAll,
  homeOf,
  repoWithScripts,
  type ScriptRepo,
  taskShell,
  trustDialog,
} from "./script-tasks.js";
import { openSessionView, sessionRow } from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";

const LAUNCH = ["#!/bin/sh", "echo ready", ""].join("\n");
const KEPT = "Keep the lights on";
const NEIGHBOUR = "Write the docs";
const ARCHIVED = "Fix the login";
const ARCHIVES_A_TASK = 120_000;

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  hardKill(leftovers.splice(0));
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
});

function teardownMarking(marker: string): string {
  return ["#!/bin/sh", `basename "$PWD" >> '${marker}'`, ""].join("\n");
}

function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function taskRow(page: Page, name: string): Locator {
  return tree(page).getByRole("treeitem", { level: 1, name, exact: true });
}

function archiveDialog(page: Page, title: string): Locator {
  return page.getByRole("dialog", { name: `Archive task “${title}”?` });
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function taskView(taskId: string): RegExp {
  return new RegExp(`/tasks/${taskId}$`, "u");
}

function worktreeOf(home: string, slug: string): string {
  return join(home, "Verdikt", "worktrees", "platform", slug);
}

function keptFiles(userData: string, taskId: string): number {
  const folder = join(userData, "archived-documents", taskId, "files");
  if (!existsSync(folder)) return 0;
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile(),
  ).length;
}

function counted(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

async function archiveFromRow(page: Page, title: string): Promise<void> {
  const dialog = await openFromRow(page, title);
  await dialog.getByRole("button", { name: /^Archive/u }).click();
}

async function restoreFromArchived(page: Page, title: string): Promise<void> {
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
}

function commitOnBranch(
  repo: string,
  { branch, change }: { branch: string; change: (folder: string) => void },
): string {
  const folder = test.info().outputPath("moves-the-branch");
  git(repo, "worktree", "add", folder, branch);
  change(folder);
  git(folder, "add", "-A");
  git(folder, "commit", "-m", "the branch moved");
  const commit = git(folder, "rev-parse", "HEAD").trim();
  git(repo, "worktree", "remove", "--force", folder);
  return commit;
}

async function openFromRow(page: Page, title: string): Promise<Locator> {
  await taskRow(page, title).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  const dialog = archiveDialog(page, title);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function startTask(
  app: ElectronApplication,
  page: Page,
  title: string,
): Promise<string> {
  await openNewTask(app, page);
  await expect(
    page.getByRole("button", { name: /^Repository: / }),
  ).toBeVisible();
  const taskId = await submitTask(page, title);
  return taskId;
}

test("archiving a task from its row says how many files are kept, runs teardown, keeps its documents and its branch, deletes only its worktree, and shows the next task", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  const marker = test.info().outputPath("torn-down");
  const userData = test.info().outputPath("user-data");
  const platform = repoWithScripts({
    launch: LAUNCH,
    teardown: teardownMarking(marker),
  });
  scratch.push(platform);
  writeFileSync(
    join(platform.root, "package.json"),
    '{ "name": "platform" }\n',
  );
  commitAll(platform.root, "add package.json");

  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, NEIGHBOUR);
    await page.getByRole("button", { name: /Trust and run/u }).click();
    await expect(taskShell(page)).toBeVisible();
    const keptId = await startTask(app, page, KEPT);
    await expect(trustDialog(page)).toHaveCount(0);
    await expect(taskShell(page)).toBeVisible();
    const archivedId = await startTask(app, page, ARCHIVED);
    await expect(trustDialog(page)).toHaveCount(0);
    await expect(taskShell(page)).toBeVisible();
    const kept = worktreeOf(home, "keep-the-lights-on");
    const archived = worktreeOf(home, "fix-the-login");
    const neighbour = worktreeOf(home, "write-the-docs");

    await showTaskView(page, KEPT);
    await page
      .getByRole("main", { name: "Task" })
      .getByRole("button", { name: "Turn off", exact: true })
      .click();
    await trustDialog(page)
      .getByRole("button", { name: /Trust and run/u })
      .click();
    await expect
      .poll(() => (existsSync(marker) ? readFileSync(marker, "utf8") : ""))
      .toBe("keep-the-lights-on\n");

    writeFileSync(join(archived, "package.json"), '{ "name": "login" }\n');
    writeFileSync(join(archived, ".env.local"), "TOKEN=1\n");
    await showTaskView(page, ARCHIVED);
    await expect(page).toHaveURL(taskView(archivedId));

    const dialog = await openFromRow(page, ARCHIVED);
    await expect(dialog.getByRole("paragraph")).toHaveText(
      /is kept\. \d+ uncommitted files are kept, and come back if you restore the task\.$/u,
    );
    await expect(dialog.getByRole("list")).toHaveCount(0);
    await expect(dialog).not.toContainText("Restore it from Archived");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await openFromRow(page, ARCHIVED);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(taskRow(page, ARCHIVED)).toBeVisible();
    expect(existsSync(archived)).toBe(true);

    rmSync(neighbour, { recursive: true, force: true });
    expect(git(platform.root, "worktree", "list", "--porcelain")).toContain(
      `worktree ${neighbour}\n`,
    );
    await openFromRow(page, ARCHIVED);
    await dialog.getByRole("button", { name: /^Archive/u }).click();

    await expect(dialog).toHaveCount(0);
    await expect(taskRow(page, ARCHIVED)).toHaveCount(0);
    await expect(page).toHaveURL(taskView(keptId));
    await expect(toast(page, "Task archived")).toContainText(
      "Fix the login · the branch is kept",
    );
    await expect
      .poll(() => (existsSync(marker) ? readFileSync(marker, "utf8") : ""))
      .toBe("keep-the-lights-on\nfix-the-login\n");
    await expect.poll(() => existsSync(archived)).toBe(false);
    expect(git(platform.root, "worktree", "list")).not.toContain(archived);
    expect(git(platform.root, "branch", "--list", "*fix-the-login")).toContain(
      "fix-the-login",
    );
    expect(existsSync(kept)).toBe(true);
    expect(git(platform.root, "worktree", "list")).toContain(kept);
    expect(git(platform.root, "worktree", "list", "--porcelain")).toContain(
      `worktree ${neighbour}\n`,
    );
    const documents = keptFiles(userData, archivedId);
    expect(documents).toBeGreaterThan(0);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    const row = page
      .getByRole("list", { name: "Archived" })
      .getByRole("listitem")
      .filter({ hasText: ARCHIVED });
    await expect(row).toContainText(counted(documents, "document"));
  });
});

test("a task archives from its “…” menu and from ⌘K, says nothing is lost when everything is committed, confirms on ⌘↵, and the last one leaves for a new task", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const first = await createTask(app, page, "Clean the cache");
    const second = await createTask(app, page, "Draft the notes", {
      repo: first.repo,
    });
    writeFileSync(join(first.worktree, "cache.md"), "cleaned\n");
    commitAll(first.worktree, "the first task's work");
    writeFileSync(join(second.worktree, "notes.md"), "drafted\n");
    commitAll(second.worktree, "the second task's work");

    await showTaskView(page, "Draft the notes");
    await expect(page).toHaveURL(taskView(second.taskId));
    await page.getByRole("button", { name: "More actions" }).click();
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Archive" })
      .click();
    const dialog = archiveDialog(page, "Draft the notes");
    await expect(dialog).toContainText("is kept.");
    await expect(dialog).not.toContainText("uncommitted");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(dialog).toHaveCount(0);
    await expect(taskRow(page, "Draft the notes")).toHaveCount(0);
    await expect(page).toHaveURL(taskView(first.taskId));
    await expect.poll(() => existsSync(second.worktree)).toBe(false);
    expect(existsSync(first.worktree)).toBe(true);

    await sendKeys(app, shortcut("command-menu"));
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await expect(menu).toBeVisible();
    await page.getByRole("combobox").fill("Archive");
    await menu.getByRole("option").filter({ hasText: "Archive…" }).click();
    const last = archiveDialog(page, "Clean the cache");
    await expect(last).toBeVisible();
    await last.getByRole("button", { name: /^Archive/u }).click();

    await expect(last).toHaveCount(0);
    await expect(page).toHaveURL(NEW_TASK_URL);
    await expect(taskRow(page, "Clean the cache")).toHaveCount(0);
    await expect.poll(() => existsSync(first.worktree)).toBe(false);
    expect(git(first.repo, "branch", "--list", "*clean-the-cache")).toContain(
      "clean-the-cache",
    );
  });
});

test("archiving a live session from its row stops its claude, shows its task, and lists it on the Archived page, its task and worktree kept", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  const title = "Implement the middleware";
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const created = await createTask(app, page, title);
    await openSessionView(page, created, title);
    await expect.poll(() => reportedArgv(fakeClaudeState()).length).toBe(1);
    const pids = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    leftovers.push(...pids);
    expect(alive(pids)).toEqual(pids);

    await sessionRow(page, title).click({ button: "right" });
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Archive session" })
      .click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(taskView(created.taskId));
    await expect(sessionRow(page, title)).toHaveCount(0);
    await expect(taskRow(page, title)).toBeVisible();
    await expect(toast(page, "Session archived")).toContainText(title);
    await expect.poll(() => alive(pids)).toEqual([]);
    expect(existsSync(created.worktree)).toBe(true);
    expect(git(created.repo, "worktree", "list")).toContain(created.worktree);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    const archived = page.getByRole("list", { name: "Archived" });
    await expect(
      archived.getByRole("heading", { name: "Archived sessions" }),
    ).toHaveText("Sessions 1");
    await expect(
      archived.getByRole("heading", { name: "Archived tasks" }),
    ).toHaveCount(0);
    await expect(
      archived.getByRole("listitem").filter({ hasText: `in ${title}` }),
    ).toHaveCount(1);
  });
});

test("a task archived then restored comes back without the panel it had", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const archived = await createTask(app, page, ARCHIVED);
    writeTaskDocument(archived.taskFolder, "plan.md", "# The plan\n");
    await taskDocumentRow(page, "plan.md").getByRole("link").click();
    await expect(tab(page, "plan.md")).toBeVisible();
    await createTask(app, page, NEIGHBOUR, { repo: archived.repo });

    const dialog = await openFromRow(page, ARCHIVED);
    await dialog.getByRole("button", { name: /^Archive/u }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => existsSync(archived.worktree)).toBe(false);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    await page
      .getByRole("list", { name: "Archived" })
      .getByRole("listitem")
      .filter({ hasText: ARCHIVED })
      .getByRole("button", { name: "Restore" })
      .click();

    await showTaskView(page, ARCHIVED);
    await expect(page).toHaveURL(taskView(archived.taskId));
    await expect(tab(page, "plan.md")).toHaveCount(0);
  });
});

test("a task archived then restored gets back its uncommitted files, changed, new and deleted, with nothing left in the user's branches", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const archived = await createTask(app, page, ARCHIVED);
    const { repo, worktree } = archived;
    writeFileSync(join(worktree, "gone.txt"), "to delete\n");
    writeFileSync(join(worktree, "changed.txt"), "before\n");
    git(worktree, "add", "gone.txt", "changed.txt");
    git(worktree, "commit", "-m", "two files");
    const branches = git(repo, "branch", "--list");
    rmSync(join(worktree, "gone.txt"));
    writeFileSync(join(worktree, "changed.txt"), "after\n");
    mkdirSync(join(worktree, "notes"));
    writeFileSync(join(worktree, "notes", "new.txt"), "brand new\n");
    const uncommitted = git(worktree, "status", "--porcelain", "-uall");

    const dialog = await openFromRow(page, ARCHIVED);
    await expect(dialog).toContainText(
      "3 uncommitted files are kept, and come back if you restore the task.",
    );
    await expect(dialog).not.toContainText("teardown");
    await dialog.getByRole("button", { name: /^Archive/u }).click();
    await expect.poll(() => existsSync(worktree)).toBe(false);
    expect(git(repo, "branch", "--list").replaceAll(/^[*+ ]+/gmu, "")).toBe(
      branches.replaceAll(/^[*+ ]+/gmu, ""),
    );
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    await page
      .getByRole("list", { name: "Archived" })
      .getByRole("listitem")
      .filter({ hasText: ARCHIVED })
      .getByRole("button", { name: "Restore" })
      .click();

    await expect
      .poll(() => existsSync(join(worktree, "notes", "new.txt")))
      .toBe(true);
    await expect
      .poll(() => git(worktree, "status", "--porcelain", "-uall"))
      .toBe(uncommitted);
    expect(readFileSync(join(worktree, "changed.txt"), "utf8")).toBe("after\n");
    expect(readFileSync(join(worktree, "notes", "new.txt"), "utf8")).toBe(
      "brand new\n",
    );
  });
});

test("restoring a task whose branch moved brings every archived change back, and says which files replaced the branch's and where those are, until it is dismissed", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { repo, worktree } = await createTask(app, page, ARCHIVED);
    writeFileSync(join(worktree, "text.txt"), "before\n");
    writeFileSync(join(worktree, "gone.txt"), "to delete\n");
    writeFileSync(join(worktree, "kept.txt"), "before\n");
    git(worktree, "add", "text.txt", "gone.txt", "kept.txt");
    git(worktree, "commit", "-m", "three files");
    const branch = git(worktree, "branch", "--show-current").trim();
    const mine = Buffer.from([0, 1, 2, 3, 0, 255]);
    writeFileSync(join(worktree, "text.txt"), "mine\n");
    writeFileSync(join(worktree, "kept.txt"), "mine\n");
    rmSync(join(worktree, "gone.txt"));
    writeFileSync(join(worktree, "logo.bin"), mine);

    await archiveFromRow(page, ARCHIVED);
    await expect.poll(() => existsSync(worktree)).toBe(false);
    commitOnBranch(repo, {
      branch,
      change: (folder) => {
        writeFileSync(join(folder, "text.txt"), "theirs\n");
        writeFileSync(join(folder, "gone.txt"), "still here\n");
        rmSync(join(folder, "kept.txt"));
        writeFileSync(join(folder, "logo.bin"), Buffer.from([0, 9, 9, 0]));
      },
    });
    await restoreFromArchived(page, ARCHIVED);

    const replaced = toast(
      page,
      "Your uncommitted changes replaced another version",
    );
    await expect(replaced).toContainText(
      `${ARCHIVED} · gone.txt, kept.txt, logo.bin, text.txt.`,
    );
    const [, shown = ""] =
      /run git show ([0-9a-f]{10}) in the worktree/u.exec(
        (await replaced.textContent()) ?? "",
      ) ?? [];
    const other = git(worktree, "show", shown);
    expect(other).toContain("+theirs");
    expect(other).toMatch(/kept\.txt\ndeleted file mode/u);
    expect(git(worktree, "show", `${shown}:gone.txt`)).toBe("still here\n");
    expect(readFileSync(join(worktree, "text.txt"), "utf8")).toBe("mine\n");
    expect(existsSync(join(worktree, "gone.txt"))).toBe(false);
    expect(readFileSync(join(worktree, "logo.bin"))).toEqual(mine);
    expect(readFileSync(join(worktree, "kept.txt"), "utf8")).toBe("mine\n");
    await expect(toast(page, "Task restored")).toBeVisible();
    await expect(toast(page, "Task restored")).toHaveCount(0, {
      timeout: 20_000,
    });
    await expect(replaced).toBeVisible();
    await replaced.getByRole("button", { name: "Dismiss" }).click();
    await expect(replaced).toHaveCount(0);
  });
});

test("restoring a task whose branch was deleted says where its files are kept, and the command it gives brings them back", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { repo, worktree } = await createTask(app, page, ARCHIVED);
    const branch = git(worktree, "branch", "--show-current").trim();
    writeFileSync(join(worktree, "new.txt"), "brand new\n");

    await archiveFromRow(page, ARCHIVED);
    await expect.poll(() => existsSync(worktree)).toBe(false);
    git(repo, "branch", "-D", branch);
    await restoreFromArchived(page, ARCHIVED);

    const said = page.getByText(
      /The uncommitted files are kept in commit [0-9a-f]{10}\. To get them back, run git branch \S+ [0-9a-f]{10}\^ in the repository, then try again\./u,
    );
    await expect(said).toBeVisible();
    const [, command = ""] =
      /run git (branch \S+ \S+) in/u.exec(await said.innerText()) ?? [];
    git(repo, ...command.split(" "));
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.poll(() => existsSync(join(worktree, "new.txt"))).toBe(true);
    expect(readFileSync(join(worktree, "new.txt"), "utf8")).toBe("brand new\n");
    expect(git(worktree, "branch", "--show-current").trim()).toBe(branch);
  });
});

test("a task whose only session is archived opens its page once it is restored", async () => {
  test.setTimeout(ARCHIVES_A_TASK);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const created = await createTask(app, page, ARCHIVED);
    await sessionRow(page, ARCHIVED).click({ button: "right" });
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Archive session" })
      .click();
    await expect(sessionRow(page, ARCHIVED)).toHaveCount(0);

    await archiveFromRow(page, ARCHIVED);
    await expect.poll(() => existsSync(created.worktree)).toBe(false);
    await restoreFromArchived(page, ARCHIVED);

    await expect(toast(page, "Task restored")).toBeVisible();
    await expect(page).toHaveURL(taskView(created.taskId));
  });
});
