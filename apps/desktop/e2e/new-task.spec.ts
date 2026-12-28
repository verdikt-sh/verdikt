import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { createGitRepo, git, installSlowGit } from "./git-repo.js";
import { settledAtLoad, hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import {
  addRepository,
  fakeClaude,
  flowOption,
  heading,
  menuButton,
  NEW_TASK_URL,
  newTaskLink,
  openNewTask,
  outsideAnyRepo,
  pressNewTask,
  pressWithCommand,
  prompt,
  removeScratch,
  scanBothThemes,
} from "./new-task-screen.js";
import { reopenApp } from "./server-screen.js";
import { taskRows } from "./sidebar-screen.js";

const PROMPT = "Fix the login form\n\nIt fails on Safari.";
const TITLE = "Fix the login form";
const SLUG = "fix-the-login-form";
const SLOW_ADD_SECONDS = 3;
const TASK_URL = /#?\/tasks\/([0-9a-f-]{36})\/sessions\/[0-9a-f-]{36}$/u;
const PATH_WITHOUT_CLAUDE = "/usr/bin:/bin:/usr/sbin:/sbin";
const MOCKUP_TASKS = mockupTasks(60);
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;

test.afterEach(removeScratch);

function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

async function choose(page: Page, label: string, item: RegExp): Promise<void> {
  await menuButton(page, label).click();
  await page.getByRole("menuitemradio", { name: item }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function launch(page: Page, text: string): Promise<string> {
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page).toHaveURL(TASK_URL);
  return TASK_URL.exec(page.url())?.[1] ?? "";
}

test("⌘N, a prompt and ⌘↵ create the task at the top of Tasks with its first session open, with a locked worktree on the user's branch and task.md", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await expect(prompt(page)).toBeFocused();
      await expect(page.locator("header", { hasText: "New task" })).toHaveCount(
        1,
      );
      await expect(
        page.getByRole("complementary", { name: "Task panel" }),
      ).toHaveCount(0);
      await scanBothThemes(page);

      await addRepository(app, page, repo);
      await expect(
        page.getByRole("button", { name: "Repository: platform" }),
      ).toBeVisible();
      await expect(page.getByText("Runs in its own worktree.")).toBeVisible();
      const taskId = await launch(page, PROMPT);

      await expect(taskRows(page).first()).toHaveAttribute("aria-label", TITLE);
      await expect(
        tree(page).getByRole("treeitem", { level: 2, name: TITLE }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("main", { name: "Session" })).toBeVisible();
      const home = await app.evaluate(({ app: electron }) =>
        electron.getPath("home"),
      );
      const worktree = join(home, "Verdikt", "worktrees", "platform", SLUG);
      await expect(page.getByText("The worktree is ready at")).toHaveCount(0);
      const listed = git(repo, "worktree", "list", "--porcelain");
      expect(listed).toContain(`worktree ${worktree}`);
      expect(listed).toContain(`branch refs/heads/verdikt/${SLUG}`);
      expect(listed).toContain(`locked verdikt:${taskId}`);
      expect(
        readFileSync(
          join(worktree, ".verdikt", "tasks", SLUG, "task.md"),
          "utf8",
        ),
      ).toBe(PROMPT);
      expect(git(worktree, "status", "--porcelain")).toBe("");
      await expect(prompt(page)).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("⌘N shows New task from a task, with its four menus, with no host call on its path", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app);
      await expect(page).toHaveURL(TASK_VIEW);
      await expect
        .poll(() =>
          settledAtLoad(page, [
            "task.list",
            "repo.list",
            "preference.get",
            "agentProvider.list",
            "agentProvider.find",
            "agentProvider.models",
            "flow.groups",
            "flow.findLaunchScript",
            "document.list",
            "document.listFiles",
            "comment.countOpen",
            "openIn.list",
          ]),
        )
        .toBe(true);
      const before = await hostCalls(page);

      await openNewTask(app, page);
      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: Opus",
      );
      await expect(menuButton(page, "Effort")).toHaveAccessibleName(
        "Effort: High",
      );
      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Default",
      );
      await expect(menuButton(page, "Repository")).toBeVisible();
      await expect(page.getByText("Setup script")).toBeVisible();
      await menuButton(page, "Model").click();
      await expect(page.getByRole("menuitemradio")).toHaveText([
        "FableFor the hardest tasks",
        "OpusFor complex tasks",
        "SonnetFast and capable",
        "HaikuFastest, for small tasks",
      ]);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);

      expect(await hostCalls(page)).toEqual(before);
    },
    { env: fakeClaude(), seed: MOCKUP_TASKS },
  );
});

test("the Model menu reads its list from the host, and shows the kept model by its own id until the list arrives", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app, {
        hold: ["agentProvider.models"],
      });
      await openNewTask(app, page);

      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: opus",
      );
      await menuButton(page, "Model").click();
      await expect(page.getByRole("menuitemradio")).toHaveText(["opus"]);
    },
    { env: fakeClaude() },
  );
});

test(`the task row and "Creating the worktree…" show before git worktree add returns ${TIMING_TAG}`, async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  const slowGit = installSlowGit(test.info().outputPath(), SLOW_ADD_SECONDS);
  const env = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app);
      await openNewTask(app, page);
      await addRepository(app, page, repo);
      await expect(
        page.getByRole("button", { name: "Repository: platform" }),
      ).toBeVisible();

      await launch(page, PROMPT);

      await expect(
        tree(page).getByRole("treeitem", {
          level: 1,
          name: TITLE,
          exact: true,
        }),
      ).toBeVisible({ timeout: 1000 });
      await expect(page.getByText("Creating the worktree…")).toBeVisible({
        timeout: 1000,
      });
      const create = (await hostCalls(page)).find(
        (call) => call.procedure === "task.create",
      );
      expect(create?.answeredAt).toBeNull();
      expect(slowGit.finished()).toBe(false);

      await expect(page.getByRole("main", { name: "Session" })).toBeVisible({
        timeout: 20_000,
      });
      expect(slowGit.finished()).toBe(true);
    },
    { env: { ...env, PATH: `${slowGit.bin}:${env.PATH ?? ""}` } },
  );
});

test("a folder that is not a repository is refused, and a worktree that fails leaves its task in the list, marked, with the reason", async () => {
  const notes = outsideAnyRepo("notes");
  mkdirSync(notes, { recursive: true });
  const empty = createGitRepo(outsideAnyRepo("empty"), { commit: false });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);

      await addRepository(app, page, notes);
      await expect(
        page.getByText("That folder is not in a git repository."),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Repository: No repository" }),
      ).toBeVisible();

      await addRepository(app, page, empty);
      await expect(
        page.getByRole("button", { name: "Repository: empty" }),
      ).toBeVisible();
      await launch(page, "Start the project");

      await expect(page.getByRole("alert")).toHaveText(
        "The repository has no branch to start the worktree from.",
      );
      await expect(
        tree(page).getByRole("treeitem", {
          name: "Start the project, worktree failed",
          exact: true,
        }),
      ).toBeVisible();
      expect(existsSync(join(empty, ".git", "worktrees"))).toBe(false);
    },
    { env: fakeClaude() },
  );
});

test("⌘N does nothing while Claude Code is missing", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(TASK_VIEW);
      await expect(
        page.getByRole("button", { name: "New task" }),
      ).toHaveAttribute("aria-disabled", "true");

      await pressNewTask(app);
      await page.waitForTimeout(500);

      await expect(heading(page)).toHaveCount(0);
      expect(page.url()).not.toContain("new-task");
    },
    { env: { PATH: PATH_WITHOUT_CLAUDE }, seed: MOCKUP_TASKS },
  );
});

test("a half-typed draft comes back after Settings, after a reload and after a relaunch, and a launch empties it", async () => {
  const userData = test.info().outputPath("user-data");
  const repo = createGitRepo(outsideAnyRepo("platform"));
  const env = fakeClaude();
  const DRAFT = "Rate limit the public API,\nfrom the incident of last";
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await prompt(page).pressSequentially("Rate limit the public API,");
      await prompt(page).press("Shift+Enter");
      await prompt(page).pressSequentially("from the incident of last");

      await pressWithCommand(app, ",");
      await expect(
        page.getByRole("navigation", { name: "Settings" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(NEW_TASK_URL);
      await expect(
        page.getByRole("navigation", { name: "Settings" }),
      ).toHaveCount(0);
      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue(DRAFT);

      await page.reload();
      await expect(newTaskLink(page)).toBeVisible();
      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue(DRAFT);
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue(DRAFT);

      await addRepository(app, page, repo);
      await expect(menuButton(page, "Repository")).toHaveAccessibleName(
        "Repository: platform main",
      );
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(TASK_URL);
      await expect(
        tree(page).getByRole("treeitem", {
          level: 1,
          name: "Rate limit the public API,",
          exact: true,
        }),
      ).toBeVisible();

      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue("");
    },
    { env },
  );
});

test("the repository, the model and the permission mode chosen are the ones proposed after a relaunch, read from the host, and the effort goes back to the default one", async () => {
  const userData = test.info().outputPath("user-data");
  const platform = createGitRepo(outsideAnyRepo("platform"));
  const widget = createGitRepo(outsideAnyRepo("widget"));
  const env = fakeClaude();
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addRepository(app, page, platform);
      await expect(menuButton(page, "Repository")).toHaveAccessibleName(
        "Repository: platform main",
      );
      await addRepository(app, page, widget);
      await expect(menuButton(page, "Repository")).toHaveAccessibleName(
        "Repository: widget main",
      );

      await choose(page, "Repository", /^platform/u);
      await choose(page, "Model", /^Fable/u);
      await choose(page, "Effort", /^Extra high/u);
      await menuButton(page, "Permissions").click();
      await expect(page.getByRole("menu")).toBeVisible();
      await scanBothThemes(page);
      await page.getByRole("menuitemradio", { name: /^Full access/u }).click();

      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Full access",
      );
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await watchHostCalls(app, { hold: ["preference.get"] });
      await openNewTask(app, page);

      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Loading…",
      );
      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: Loading…",
      );
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await openNewTask(app, page);

      await expect(menuButton(page, "Repository")).toHaveAccessibleName(
        "Repository: platform main",
      );
      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: Fable",
      );
      await expect(menuButton(page, "Effort")).toHaveAccessibleName(
        "Effort: High",
      );
      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Full access",
      );
      await menuButton(page, "Permissions").click();
      await expect(
        page.getByRole("menuitemradio", { name: /^Full access/u }),
      ).toBeChecked();
      await expect(
        page.getByRole("menuitemradio", { checked: true }),
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await menuButton(page, "Repository").click();
      await expect(
        page.getByRole("menuitemradio", { name: /^platform/u }),
      ).toHaveText("platformLast used");
      await expect(
        page.getByRole("menuitemradio", { name: /^platform/u }),
      ).toBeChecked();
    },
    { env },
  );
});

test("Esc closes the menu that is open, then goes back from No flow to the flows with the prompt kept, where it does nothing", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(TASK_VIEW);
      await openNewTask(app, page);

      await menuButton(page, "Effort").click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(heading(page)).toBeVisible();

      await prompt(page).fill("Fix the login");
      await page.keyboard.press("Escape");
      await expect(flowOption(page, "No flow")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const flows = page.url();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      await expect(heading(page)).toBeVisible();
      expect(page.url()).toBe(flows);

      await page.keyboard.press("Enter");
      await expect(prompt(page)).toHaveValue("Fix the login");
    },
    { env: fakeClaude(), seed: MOCKUP_TASKS },
  );
});
