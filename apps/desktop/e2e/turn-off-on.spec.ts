import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { alive, hardKill } from "@repo/host/test/process-probe";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { git } from "./git-repo.js";
import { type TestHome, withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  openNewTask,
  submitTask,
} from "./new-task-screen.js";
import {
  homeOf,
  launchLog,
  portIn,
  repoWithScripts,
  type ScriptRepo,
  taskShell,
  teardownLog,
  trustDialog,
  writeTeardown,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { terminalScreen } from "./terminal-screen.js";

const PROMPT = "Fix the login form\n\nIt fails on Safari.";
const TITLE = "Fix the login form";
const OTHER_TITLE = "Keep the lights on";

const LAUNCH = [
  "#!/bin/sh",
  'echo "port=$VERDIKT_PORT"',
  'echo "$VERDIKT_PORT" >> .verdikt/launches',
  "sleep 300 &",
  "echo $! > .verdikt/server.pid",
  "",
].join("\n");
const LOOPS = [
  "#!/bin/sh",
  "echo $$ > .verdikt/launch.pid",
  "echo waiting",
  "while [ ! -e .verdikt/go ]; do sleep 0.1; done",
  "",
].join("\n");
const TEARDOWN = [
  "#!/bin/sh",
  'echo "tearing down $VERDIKT_PORT"',
  'echo "$VERDIKT_PORT" > .verdikt/torn-down',
  "",
].join("\n");
const TASK = "Fix the login";
const OFF_BAR = "This task is off. Its worktree and branch are kept.";
const SHUTS_A_SHELL = 120_000;

let home: TestHome | null = null;
const scratch: ScriptRepo[] = [];
const started: number[] = [];

test.afterEach(() => {
  cleanCreatedTasks();
  hardKill(started.splice(0));
  for (const made of scratch.splice(0)) made.remove();
  if (home !== null) {
    rmSync(home.home, { recursive: true, force: true });
    home = null;
  }
});

function keep(made: ScriptRepo): ScriptRepo {
  scratch.push(made);
  return made;
}

function captured(pid: number): number {
  started.push(pid);
  return pid;
}

function marker(worktree: string, name: string): string | null {
  const path = join(worktree, ".verdikt", name);
  return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
}

async function shellPid(page: Page): Promise<number> {
  await expect(terminalScreen(page)).toContainText(/\S/u);
  await page.keyboard.type('echo "pid:$$"');
  await page.keyboard.press("Enter");
  await expect(terminalScreen(page)).toContainText(/pid:\d+/u);
  const text = (await terminalScreen(page).textContent()) ?? "";
  return Number(/pid:(\d+)/u.exec(text)?.[1] ?? Number.NaN);
}

type StartedTask = { worktree: string; port: number };

async function startTask(
  app: ElectronApplication,
  page: Page,
  platform: ScriptRepo,
): Promise<StartedTask> {
  const worktree = join(
    await homeOf(app),
    "Verdikt",
    "worktrees",
    "platform",
    "fix-the-login",
  );
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitTask(page, TASK);
  await page.getByRole("button", { name: /Trust and run/u }).click();
  const log = launchLog(page);
  await expect(log).toContainText("port=");
  return { worktree, port: await portIn(log) };
}

async function turnOffFromView(page: Page): Promise<void> {
  await page.getByTitle(`Open the task: ${TASK}`, { exact: true }).click();
  await expect(page).toHaveURL(/\/tasks\/[^/]+$/u);
  await turnButton(page, "Turn off").click();
}

function taskRow(page: Page, name: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name, exact: true });
}

function view(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function turnButton(
  page: Page,
  name: "Turn off" | "Turn on" | "Resume",
): Locator {
  return view(page).getByRole("button", { name, exact: true });
}

async function expectMockupPadding(button: Locator): Promise<void> {
  await expect(button).toHaveCSS("padding-left", "8px");
  await expect(button).toHaveCSS("padding-right", "8px");
}

async function scanBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAccessibilityViolations(page, { electron: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("a task turns off from its view, stays off after a relaunch with its row dimmed under an off pill, and turns on again", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  home = testHome;
  const options = { env: fakeClaude(), home: testHome };
  let taskId = "";

  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      ({ taskId } = await createTask(app, page, PROMPT));
      await showTaskView(page, TITLE);
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));

      await expect(turnButton(page, "Turn off")).toBeVisible();
      await expect(view(page)).toContainText("OnTurn off");
      await expectMockupPadding(turnButton(page, "Turn off"));

      await turnButton(page, "Turn off").click();

      await expect(
        page.getByText("Task turned off. Worktree and branch are kept."),
      ).toBeVisible();
      await expect(turnButton(page, "Turn on")).toBeVisible();
      await expect(view(page)).toContainText("OffTurn on");
      await expectMockupPadding(turnButton(page, "Turn on"));
      const row = taskRow(page, `${TITLE}, off`);
      await expect(row).toHaveAttribute("data-off", "true");
      await expect(row).toHaveAttribute("aria-selected", "true");
      await scanBothThemes(page);

      await openNewTask(app, page);
      await submitTask(page, OTHER_TITLE);
      await expect(taskShell(page)).toBeVisible();
      await taskRow(page, OTHER_TITLE).click();
    },
    options,
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expect(
        page.getByRole("heading", { level: 1, name: OTHER_TITLE }),
      ).toBeVisible();
      const row = taskRow(page, `${TITLE}, off`);
      await expect(row).toHaveAttribute("data-off", "true");
      await expect(row).toHaveAttribute("aria-selected", "false");
      await expect(row.getByRole("link")).toHaveCSS("opacity", "0.65");
      await expect(row.getByText("off", { exact: true })).toBeVisible();
      await scanBothThemes(page);

      await row.click();
      await expect(turnButton(page, "Turn on")).toBeVisible();
      await expect(view(page)).toContainText("OffTurn on");

      await turnButton(page, "Turn on").click();

      await expect(page.getByText("Turning on…")).toBeVisible();
      const on = taskRow(page, TITLE);
      await expect(on).not.toHaveAttribute("data-off");
      await expect(turnButton(page, "Turn off")).toBeVisible();
      await expect(view(page)).toContainText("ReadyTurn off");
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
      await expect(taskShell(page)).toHaveCount(0);
    },
    options,
  );
});

test("Turn off stops the shell and what launch left, runs teardown with the task's port, and keeps the worktree and the branch; Turn on runs launch again on the task's view, and the work view opens a new shell, with the same port", async () => {
  test.setTimeout(SHUTS_A_SHELL);
  const platform = keep(
    repoWithScripts({ launch: LAUNCH, teardown: TEARDOWN }),
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { worktree, port } = await startTask(app, page, platform);
    await expect(taskShell(page)).toBeVisible();
    const shell = captured(await shellPid(page));
    const server = captured(Number(marker(worktree, "server.pid")));
    expect(alive([shell, server])).toEqual([shell, server]);

    await turnOffFromView(page);
    await trustDialog(page)
      .getByRole("button", { name: /Trust and run/u })
      .click();

    await expect.poll(() => marker(worktree, "torn-down")).toBe(String(port));
    await expect.poll(() => alive([shell, server])).toEqual([]);
    expect(existsSync(worktree)).toBe(true);
    expect(git(platform.root, "worktree", "list")).toContain(worktree);
    expect(git(platform.root, "branch", "--list", "*fix-the-login")).toContain(
      "fix-the-login",
    );
    await expect(taskRow(page, `${TASK}, off`)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/work$/u);
    await expect(teardownLog(page)).toContainText(
      `tearing down ${String(port)}`,
    );
    await expect(page.getByText(OFF_BAR)).toBeVisible();
    await expect(taskShell(page)).toHaveCount(0);
    await scanBothThemes(page);

    await showTaskView(page, TASK);
    await turnButton(page, "Turn on").click();

    await expect
      .poll(() => marker(worktree, "launches"))
      .toBe(`${String(port)}\n${String(port)}`);
    await expect(turnButton(page, "Turn off")).toBeVisible();
    await expect(page).toHaveURL(/\/tasks\/[^/]+$/u);
    await expect(taskShell(page)).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/work$/u);
    await expect(taskShell(page)).toBeVisible();
    captured(Number(marker(worktree, "server.pid")));
    const again = captured(await shellPid(page));
    expect(again).not.toBe(shell);
    await page.keyboard.type('echo "port:$VERDIKT_PORT"');
    await page.keyboard.press("Enter");
    await expect(terminalScreen(page)).toContainText(`port:${String(port)}`);
    await expect(taskRow(page, TASK)).toBeVisible();
    await expect(taskRow(page, TASK)).not.toHaveAttribute("data-off");
  });
});

test("Don't run leaves teardown unrun and the task off, with its processes stopped all the same, and Review the script asks again", async () => {
  test.setTimeout(SHUTS_A_SHELL);
  const platform = keep(
    repoWithScripts({ launch: LAUNCH, teardown: TEARDOWN }),
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { worktree } = await startTask(app, page, platform);
    await expect(taskShell(page)).toBeVisible();
    const shell = captured(await shellPid(page));
    const server = captured(Number(marker(worktree, "server.pid")));

    await turnOffFromView(page);
    await trustDialog(page).getByRole("button", { name: "Don't run" }).click();

    await expect(trustDialog(page)).toHaveCount(0);
    await expect.poll(() => alive([shell, server])).toEqual([]);
    expect(marker(worktree, "torn-down")).toBeNull();
    await expect(turnButton(page, "Turn on")).toBeVisible();
    await page.goBack();
    await expect(page.getByText("teardown did not run")).toBeVisible();
    await expect(page.getByText(OFF_BAR)).toBeVisible();
    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(trustDialog(page)).toBeVisible();
    expect(marker(worktree, "torn-down")).toBeNull();
  });
});

test("a teardown.sh changed since it was trusted asks again with its diff", async () => {
  const platform = keep(
    repoWithScripts({ launch: LAUNCH, teardown: TEARDOWN }),
  );
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { worktree, port } = await startTask(app, page, platform);
      await expect(taskShell(page)).toBeVisible();
      await turnOffFromView(page);
      await trustDialog(page)
        .getByRole("button", { name: /Trust and run/u })
        .click();
      await expect.poll(() => marker(worktree, "torn-down")).not.toBeNull();
      await turnButton(page, "Turn on").click();
      await expect
        .poll(() => marker(worktree, "launches"))
        .toBe(`${String(port)}\n${String(port)}`);
      writeTeardown(worktree, `${TEARDOWN}echo "and the cache"\n`);

      await turnButton(page, "Turn off").click();

      await expect(trustDialog(page)).toContainText(
        "teardown.sh changed since you trusted it",
      );
      await expect(trustDialog(page)).toContainText('echo "and the cache"');
    },
    { env: fakeClaude() },
  );
});

test("a task on across a relaunch reads paused, and Turn off from its menu runs teardown", async () => {
  const platform = keep(
    repoWithScripts({ launch: LAUNCH, teardown: TEARDOWN }),
  );
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  home = testHome;
  let worktree = "";
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      ({ worktree } = await startTask(app, page, platform));
      await expect(taskShell(page)).toBeVisible();
    },
    { home: testHome },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      const paused = taskRow(page, `${TASK}, paused`);
      await expect(paused).toHaveAttribute("data-paused", "true");
      await expect(paused).not.toHaveAttribute("data-off");
      await expect(paused.getByText("paused", { exact: true })).toBeVisible();
      await expect(paused.getByRole("link")).toHaveCSS("opacity", "0.65");
      await scanBothThemes(page);
      await paused.click({ button: "right" });
      await expect(
        page.getByRole("menu").getByRole("menuitem").first(),
      ).toHaveText("Resume");
      await page
        .getByRole("menu")
        .getByRole("menuitem", { name: "Turn off", exact: true })
        .click();
      await trustDialog(page)
        .getByRole("button", { name: /Trust and run/u })
        .click();

      await expect.poll(() => marker(worktree, "torn-down")).not.toBeNull();
      await expect(taskRow(page, `${TASK}, off`)).toHaveAttribute(
        "data-off",
        "true",
      );
    },
    { home: testHome },
  );
});

test("a task on across a relaunch reads Paused in its view, and Resume runs launch again with the same port", async () => {
  const platform = keep(
    repoWithScripts({ launch: LAUNCH, teardown: TEARDOWN }),
  );
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  home = testHome;
  let first: StartedTask = { worktree: "", port: 0 };
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      first = await startTask(app, page, platform);
      await expect(taskShell(page)).toBeVisible();
    },
    { home: testHome },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await showTaskView(page, TASK);
      await expect(page).toHaveURL(/\/tasks\/[^/]+$/u);
      await expect(view(page)).toContainText("PausedResume");
      await expectMockupPadding(turnButton(page, "Resume"));

      await turnButton(page, "Resume").click();

      await expect(page.getByText("Turning on…")).toBeVisible();
      await expect
        .poll(() => marker(first.worktree, "launches"))
        .toBe(`${String(first.port)}\n${String(first.port)}`);
      captured(Number(marker(first.worktree, "server.pid")));
      await expect(taskRow(page, TASK)).not.toHaveAttribute("data-paused");
      await expect(page).toHaveURL(/\/tasks\/[^/]+$/u);
    },
    { home: testHome },
  );
});

test("Turn off during a launch that loops stops it, then runs teardown", async () => {
  const platform = keep(repoWithScripts({ launch: LOOPS, teardown: TEARDOWN }));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const worktree = join(
      await homeOf(app),
      "Verdikt",
      "worktrees",
      "platform",
      "fix-the-login",
    );
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, TASK);
    await page.getByRole("button", { name: /Trust and run/u }).click();
    await expect(launchLog(page)).toContainText("waiting");
    const launch = captured(Number(marker(worktree, "launch.pid")));
    expect(alive([launch])).toEqual([launch]);

    await turnOffFromView(page);
    await trustDialog(page)
      .getByRole("button", { name: /Trust and run/u })
      .click();

    await expect.poll(() => alive([launch])).toEqual([]);
    await expect.poll(() => marker(worktree, "torn-down")).not.toBeNull();
  });
});
