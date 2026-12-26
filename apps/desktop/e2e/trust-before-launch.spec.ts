import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  chooseBranch,
  fakeClaude,
  flowOption,
  heading,
  openNewTask,
  pressNewTask,
  pressWithCommand,
  prompt,
  scanBothThemes,
  startQuestion,
  submitSession,
  trustAndStart,
} from "./new-task-screen.js";
import {
  checkOutAnotherLaunch,
  commitAll,
  homeOf,
  repoAskingInItsTask,
  repoWithLaunch,
  type ScriptRepo,
  trustDialog,
  writeLaunch,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";

const STEP_URL = /\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u;
const SESSION_URL = /\/tasks\/[\w-]+\/sessions\/[\w-]+$/u;
const FLOW = [
  "description: Says it is done",
  "steps:",
  "  - run: ./.verdikt/scripts/say.sh",
  "    id: say",
  "",
].join("\n");
const SAY = '#!/bin/sh\necho "the step ran"\n';
const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function launchSaying(version: string): string {
  return `#!/bin/sh\necho "${version}" >> .verdikt/launched\n`;
}

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function withFlow(made: ScriptRepo): ScriptRepo {
  scratch.push(made);
  put(made.root, ".verdikt/flows/ship.yaml", FLOW);
  put(made.root, ".verdikt/scripts/say.sh", SAY);
  git(made.root, "add", ".verdikt/flows", ".verdikt/scripts");
  commitAll(made.root, "add a flow");
  return made;
}

function commitLaunch(root: string, version: string): void {
  writeLaunch(root, launchSaying(version));
  commitAll(root, `launch ${version}`);
}

async function openFlows(
  app: ElectronApplication,
  page: Page,
  { root }: ScriptRepo,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await pressNewTask(app);
  await expect(flowOption(page, "/ship")).toBeVisible();
}

async function launchShip(page: Page): Promise<void> {
  await flowOption(page, "/ship").click();
  await page.getByRole("button", { name: /^Launch/u }).click();
}

async function launchShipAgain(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await pressNewTask(app);
  await expect(heading(page)).toBeVisible();
  await launchShip(page);
}

function step(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function notRun(page: Page): Locator {
  return page.getByRole("region", { name: "Scripts not run" });
}

function taskRows(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" }).getByRole("treeitem");
}

async function worktrees(app: ElectronApplication): Promise<string> {
  return join(await homeOf(app), "Verdikt", "worktrees", "platform");
}

function expectNothingMade({ root }: ScriptRepo, folder: string): void {
  expect(git(root, "worktree", "list").split("\n")).toHaveLength(1);
  expect(git(root, "branch", "--format=%(refname:short)")).toBe("main");
  expect(existsSync(folder)).toBe(false);
}

async function cancel(page: Page): Promise<void> {
  await startQuestion(page).getByRole("button", { name: "Cancel" }).click();
  await expect(startQuestion(page)).toHaveCount(0);
}

test("a flow asks for launch.sh before anything exists, then only when it changed or is another one on the branch chosen", async () => {
  const platform = withFlow(repoWithLaunch(launchSaying("version 1")));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const folder = await worktrees(app);
    await openFlows(app, page, platform);

    await launchShip(page);
    await expect(startQuestion(page)).toContainText(
      "Run the 2 scripts of this task?",
    );
    await expect(startQuestion(page)).toContainText(
      /launch\.sh\s*project, new · prepares the worktree.*version 1.*say\.sh/su,
    );
    await scanBothThemes(page);
    await cancel(page);
    await expect(page).toHaveURL(/\/new-task/u);
    await expect(taskRows(page)).toHaveCount(0);
    expectNothingMade(platform, folder);

    await page.getByRole("button", { name: /^Launch/u }).click();
    await trustAndStart(page);
    await expect(page).toHaveURL(STEP_URL);
    await expect(step(page)).toContainText("the step ran");
    await expect(trustDialog(page)).toHaveCount(0);

    await expect(taskRows(page)).not.toHaveCount(0);
    const first = page.url();
    await launchShipAgain(app, page);
    await expect(page).toHaveURL(STEP_URL);
    expect(page.url()).not.toBe(first);
    await expect(step(page)).toContainText("the step ran");
    await expect(trustDialog(page)).toHaveCount(0);

    git(platform.root, "branch", "other");
    commitLaunch(platform.root, "version 2");
    await launchShipAgain(app, page);
    await expect(startQuestion(page)).toContainText(
      "Run the script of this task?",
    );
    await expect(startQuestion(page)).toContainText(
      "project, changed · prepares the worktree",
    );
    await expect(startQuestion(page)).toContainText("+1 \u22121");
    await trustAndStart(page);
    await expect(step(page)).toContainText("the step ran");

    git(platform.root, "checkout", "--quiet", "other");
    commitLaunch(platform.root, "version on other");
    git(platform.root, "checkout", "--quiet", "main");
    await pressNewTask(app);
    await chooseBranch(page, "other");
    await launchShip(page);
    await expect(startQuestion(page)).toContainText("version on other");
    await expect(startQuestion(page)).toContainText("+1 \u22121");
  });
});

test("without a flow launch.sh is asked for before the task exists: Cancel keeps the text, Trust and start opens the session", async () => {
  const platform = withFlow(repoWithLaunch(launchSaying("version 1")));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const folder = await worktrees(app);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await prompt(page).fill("Fix the login");

      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(startQuestion(page)).toContainText("version 1");
      await cancel(page);
      await expect(prompt(page)).toHaveValue("Fix the login");
      await expect(taskRows(page)).toHaveCount(0);
      expectNothingMade(platform, folder);

      await page.keyboard.press("ControlOrMeta+Enter");
      await trustAndStart(page);
      await expect(page).toHaveURL(SESSION_URL);
      await expect
        .poll(() =>
          existsSync(join(folder, "fix-the-login", ".verdikt", "launched")),
        )
        .toBe(true);
      await expect(trustDialog(page)).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("a launch.sh changed while its question is open is asked for again, and the answer to the old one starts nothing", async () => {
  const platform = withFlow(repoWithLaunch(launchSaying("version 1")));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const folder = await worktrees(app);
    await openFlows(app, page, platform);
    await launchShip(page);
    await expect(startQuestion(page)).toContainText("version 1");

    commitLaunch(platform.root, "version 2");
    await trustAndStart(page);

    await expect(startQuestion(page)).toContainText("version 2");
    await expect(taskRows(page)).toHaveCount(0);
    expectNothingMade(platform, folder);
    await trustAndStart(page);
    await expect(step(page)).toContainText("the step ran");
  });
});

test("a script step whose launch.sh is not the one trusted before the launch asks for it, says so once refused, and starts by itself once trusted", async () => {
  const platform = withFlow(repoWithLaunch(launchSaying("version 1")));
  checkOutAnotherLaunch(platform.root, launchSaying("version 2"));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const launched = join(await worktrees(app), "ship", ".verdikt", "launched");
    await openFlows(app, page, platform);
    await launchShip(page);
    await trustAndStart(page);
    await expect(page).toHaveURL(STEP_URL);

    await expect(trustDialog(page)).toContainText(
      "launch.sh changed since you trusted it",
    );
    await expect(trustDialog(page)).toContainText("version 2");
    await page.getByRole("button", { name: "Don't run" }).click();
    await expect(notRun(page)).toContainText(
      "launch did not run, so the step has not started",
    );
    await scanBothThemes(page);
    expect(existsSync(launched)).toBe(false);

    await page.getByRole("button", { name: "Review the script" }).click();
    await page.getByRole("button", { name: /Trust and run/u }).click();
    await expect(step(page)).toContainText("the step ran");
    await expect(step(page)).toContainText("exit 0");
    expect(existsSync(launched)).toBe(true);
  });
});

test("a script step asks for a launch.sh no question could show before the launch", async () => {
  const platform = withFlow(repoAskingInItsTask(launchSaying("version 1")));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openFlows(app, page, platform);
    await launchShip(page);
    await page.getByRole("button", { name: "Trust and start" }).click();
    await expect(page).toHaveURL(STEP_URL);

    await expect(trustDialog(page)).toContainText(
      "Run launch.sh from platform?",
    );
    await page.getByRole("button", { name: /Trust and run/u }).click();
    await expect(step(page)).toContainText("the step ran");
  });
});

test("Settings lists launch.sh and each flow script of a trusted repository, and Revoke makes the next launch ask for both", async () => {
  const platform = withFlow(repoWithLaunch(launchSaying("version 1")));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openFlows(app, page, platform);
    await pressWithCommand(app, ",");
    await page.getByRole("link", { name: "Scripts", exact: true }).click();
    await expect(page.getByText("No repository trusted yet.")).toBeVisible();

    await launchShipAgain(app, page);
    await trustAndStart(page);
    await expect(step(page)).toContainText("the step ran");
    await pressWithCommand(app, ",");
    await page.getByRole("link", { name: "Scripts", exact: true }).click();
    const trusted = page.getByRole("list", { name: "Repositories you trust" });
    await expect(trusted.getByRole("listitem")).toHaveText(
      /^platform\s*Trusted · launch\.sh, 1 flow script\s*\.verdikt\/scripts\/say\.sh\s*Revoke$/u,
    );
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Revoke platform" }).click();
    await expect(page.getByText("No repository trusted yet.")).toBeVisible();
    await launchShipAgain(app, page);
    await expect(startQuestion(page)).toContainText(
      "Run the 2 scripts of this task?",
    );
  });
});

test("a flow started in a task whose launch.sh was refused waits for it, across a restart of the app, and runs once it is trusted", async () => {
  const platform = withFlow(repoAskingInItsTask(launchSaying("version 1")));
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  const options = { env: fakeClaude(), home };
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        await submitSession(page, "Fix the login");
        await page.getByRole("button", { name: "Don't run" }).click();
        await expect(notRun(page)).toContainText(
          "launch did not run, so the agent has not started",
        );

        await page
          .getByRole("tree", { name: "Tasks" })
          .getByRole("treeitem", { level: 2, name: "New session" })
          .click();
        await prompt(page).fill("/ship");
        await page.keyboard.press("ControlOrMeta+Enter");
        await page.getByRole("button", { name: "Trust and start" }).click();
        await expect(page).toHaveURL(STEP_URL);

        await expect(trustDialog(page)).toContainText(
          "Run launch.sh from platform?",
        );
        await page.getByRole("button", { name: "Don't run" }).click();
        await expect(notRun(page)).toContainText(
          "launch did not run, so the step has not started",
        );
        await expect(step(page)).not.toContainText("the step ran");
      },
      options,
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await page
          .getByRole("tree", { name: "Tasks" })
          .getByRole("treeitem", { level: 3 })
          .first()
          .getByRole("link")
          .click();
        await expect(page.getByText("Step 1 was stopped")).toBeVisible();
        await page.getByRole("button", { name: "Retry" }).click();

        await expect(trustDialog(page)).toContainText(
          "Run launch.sh from platform?",
        );
        await expect(step(page)).toHaveCount(0);
        await page.getByRole("button", { name: /Trust and run/u }).click();
        await expect(step(page)).toContainText("the step ran");
        expect(
          existsSync(
            join(await worktrees(app), "fix-the-login", ".verdikt", "launched"),
          ),
        ).toBe(true);
      },
      options,
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});
