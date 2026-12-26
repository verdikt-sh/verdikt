import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { createGitRepo, installSlowGit } from "./git-repo.js";
import { watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  flowOption,
  openNewTask,
  openTaskView,
  outsideAnyRepo,
  pressNewTask,
  removeScratch,
  scanBothThemes,
} from "./new-task-screen.js";
import { commitAll, homeOf } from "./script-tasks.js";

const SLOW_ADD_SECONDS = 4;
const RESTORES_TWICE = 180_000;
const SECRET = "s3cret-value-never-written";
const TITLE = "Greet Ada";
const TASK_URL = /\/tasks\/([\w-]+)$/u;
const STEP_URL = /\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u;
const FLOW = [
  'title: "Greet ${{ inputs.name }}"',
  "inputs:",
  "  name: { type: text, required: true, label: Name }",
  "  note: { type: text, label: Note }",
  "  code: { type: text, secret: true, label: Code }",
  "steps:",
  "  - run: ./.verdikt/scripts/say.sh",
  "    id: say",
  "",
].join("\n");
const SAY = '#!/bin/sh\necho "the step ran"\n';
const TASK_MD = [
  `# ${TITLE}`,
  "",
  "/greet Ada",
  "",
  "Started from `main`.",
  "",
  "## Inputs",
  "",
  "| Input | Value |",
  "| --- | --- |",
  "| name | Ada |",
  "| code | •••• |",
  "",
  "## Steps",
  "",
  "1. **say** · script · `.verdikt/scripts/say.sh`",
  "",
].join("\n");

test.afterEach(removeScratch);

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function repoWithGreet(): string {
  const root = createGitRepo(outsideAnyRepo("platform"));
  put(root, ".verdikt/flows/greet.yaml", FLOW);
  put(root, ".verdikt/scripts/say.sh", SAY);
  commitAll(root, "add a flow");
  return root;
}

function form(page: Page): Locator {
  return page.getByRole("form", { name: "Inputs of /greet" });
}

function taskPage(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function step(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function rows(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 });
}

function taskIdOf(page: Page): string {
  return /\/tasks\/([\w-]+)/u.exec(page.url())?.[1] ?? "";
}

async function fillGreet(
  app: ElectronApplication,
  page: Page,
  root: string,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await pressNewTask(app);
  await flowOption(page, "/greet").click();
  await page.getByRole("link", { name: /^Continue with \/greet/u }).click();
  await form(page).getByLabel(/^Name/u).fill("Ada");
  await form(page).getByLabel(/^Code/u).fill(SECRET);
}

async function launch(page: Page): Promise<void> {
  await form(page)
    .getByRole("button", { name: /^Launch/u })
    .click();
  await page.getByRole("button", { name: "Trust and start" }).click();
}

async function worktreesOf(app: ElectronApplication): Promise<string> {
  return join(await homeOf(app), "Verdikt", "worktrees", "platform");
}

function madeIn(worktrees: string): string[] {
  return existsSync(worktrees)
    ? readdirSync(worktrees).map((name) => join(worktrees, name))
    : [];
}

function taskMdsIn(worktrees: string): string[] {
  return madeIn(worktrees)
    .map((made) => join(made, ".verdikt", "tasks", basename(made), "task.md"))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8"));
}

function filesHolding(folder: string, text: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file).includes(text));
}

async function notesLoadingPages(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "__loadingPages", seen);
    new MutationObserver(() => {
      if (document.querySelector('[role="status"][aria-label="Loading"]')) {
        seen.push(location.pathname);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

function loadingPages(page: Page): Promise<unknown> {
  return page.evaluate(() => Reflect.get(window, "__loadingPages") as unknown);
}

test(`a launch opens the page of the task before its worktree is made ${TIMING_TAG}`, async () => {
  const root = repoWithGreet();
  const slowGit = installSlowGit(test.info().outputPath(), SLOW_ADD_SECONDS);
  const env = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await fillGreet(app, page, root);

      await launch(page);

      await expect(taskPage(page)).toContainText("Creating the worktree…");
      await expect(page).toHaveURL(TASK_URL);
      await expect(rows(page)).toHaveAccessibleName(new RegExp(TITLE, "u"));
      await scanBothThemes(page);
      expect(slowGit.finished()).toBe(false);

      await expect(page).toHaveURL(STEP_URL, { timeout: 20_000 });
      expect(slowGit.finished()).toBe(true);
    },
    { env: { ...env, PATH: `${slowGit.bin}:${env.PATH ?? ""}` } },
  );
});

test("a launch goes to the first step by itself with no loading page, and tells itself in task.md without the secret, kept nowhere", async () => {
  const root = repoWithGreet();
  const home = prepareTestHome();
  const userData = test.info().outputPath("user-data");
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await fillGreet(app, page, root);
        await notesLoadingPages(page);

        await launch(page);

        await expect(page).toHaveURL(STEP_URL);
        await expect(step(page)).toContainText("the step ran");
        expect(await loadingPages(page)).toEqual([]);
        expect(taskMdsIn(await worktreesOf(app))).toEqual([TASK_MD]);
      },
      { home },
    );
    expect(filesHolding(userData, TITLE)).not.toEqual([]);
    expect(filesHolding(userData, SECRET)).toEqual([]);
    expect(filesHolding(home.home, SECRET)).toEqual([]);
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("a launch refused after the page of the task opened comes back to the form with its fields filled, and leaves no task", async () => {
  const root = repoWithGreet();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await watchHostCalls(app, { slow: { "task.create": 2000 } });
    await fillGreet(app, page, root);
    await launch(page);
    await expect(taskPage(page)).toContainText("Creating the worktree…");

    renameSync(root, `${root}-gone`);

    await expect(form(page).getByLabel(/^Name/u)).toHaveValue("Ada");
    await expect(form(page).getByLabel(/^Code/u)).toHaveValue(SECRET);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
    await expect(rows(page)).toHaveCount(0);

    renameSync(`${root}-gone`, root);
    await form(page)
      .getByRole("button", { name: /^Launch/u })
      .click();
    await expect(page).toHaveURL(STEP_URL);
    await expect(rows(page)).toHaveCount(1);
  });
});

test("a user who left the page of the task while its worktree was made is not brought back to it", async () => {
  const root = repoWithGreet();
  const slowGit = installSlowGit(test.info().outputPath(), SLOW_ADD_SECONDS);
  const env = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await fillGreet(app, page, root);
      await launch(page);
      await expect(taskPage(page)).toContainText("Creating the worktree…");
      const taskId = taskIdOf(page);

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Archived" })
        .click();
      await expect(page).toHaveURL(/\/archived/u);

      const worktrees = await worktreesOf(app);
      await expect
        .poll(() => taskMdsIn(worktrees), { timeout: 20_000 })
        .toEqual([TASK_MD]);
      await openTaskView(page, taskId);
      await expect(taskPage(page)).toContainText("/greetDone");
      await expect(page).toHaveURL(TASK_URL);
    },
    { env: { ...env, PATH: `${slowGit.bin}:${env.PATH ?? ""}` } },
  );
});

test("task.md is the same after a failed worktree is retried, a deleted one restored, and an archived task brought back", async () => {
  test.setTimeout(RESTORES_TWICE);
  const root = repoWithGreet();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const worktrees = await worktreesOf(app);
    mkdirSync(worktrees, { recursive: true });
    chmodSync(worktrees, 0o555);
    await fillGreet(app, page, root);
    await launch(page);
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    expect(madeIn(worktrees)).toEqual([]);

    chmodSync(worktrees, 0o755);
    await retry.click();
    await expect.poll(() => taskMdsIn(worktrees)).toEqual([TASK_MD]);
    await expect(retry).toHaveCount(0);
    const taskId = taskIdOf(page);

    for (const made of madeIn(worktrees)) {
      rmSync(made, { recursive: true, force: true });
    }
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    await openTaskView(page, taskId);
    await page.getByRole("button", { name: "Restore" }).click();
    await expect
      .poll(() => taskMdsIn(worktrees), { timeout: 60_000 })
      .toEqual([TASK_MD]);
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "Task restored" }),
    ).toBeVisible({ timeout: 60_000 });

    await rows(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page
      .getByRole("dialog", { name: `Archive task “${TITLE}”?` })
      .getByRole("button", { name: /^Archive/u })
      .click();
    await expect.poll(() => madeIn(worktrees)).toEqual([]);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Archived" })
      .click();
    await page
      .getByRole("list", { name: "Archived" })
      .getByRole("listitem")
      .filter({ hasText: TITLE })
      .getByRole("button", { name: "Restore" })
      .click();
    await expect
      .poll(() => taskMdsIn(worktrees), { timeout: 60_000 })
      .toEqual([TASK_MD]);
  });
});
