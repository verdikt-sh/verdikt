import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  openNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const STEP_URL = /\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/\d+$/u;
const SESSION_URL = /\/tasks\/[\w-]+\/sessions\/[\w-]+$/u;

const REPORT = `version: 2
description: Count the videos of a client, then publish its report
steps:
  - tool: stats/count
    id: count
  - tool: reports/publish
    id: publish
    confirm: true
    with:
      client: nova
`;

const COUNT = `#!/usr/bin/env bash
# Count the videos.
# outputs: [total]
echo "counting" >&2
echo '{"total": 12}'
`;

const PUBLISH = `#!/usr/bin/env bash
# Publish a report.
#
# inputs:
#   client: { type: text, required: true }
# secrets: [REPORTS_TOKEN]

echo "$2" >> "$HOME/published"
echo "Uploaded the report of $2" >&2
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function repoWithTools(): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  put(made.root, ".verdikt/flows/report.yaml", REPORT);
  put(made.root, ".verdikt/tools/stats/count.sh", COUNT);
  put(made.root, ".verdikt/tools/reports/publish.sh", PUBLISH);
  commitAll(made.root, "add a flow that runs tools");
  return made;
}

function launchQuestion(page: Page, tools: number): Locator {
  const count = tools === 1 ? "1 tool" : `${String(tools)} tools`;
  return page.getByRole("dialog", { name: `Trust ${count} of this branch?` });
}

function runQuestion(page: Page): Locator {
  return page.getByRole("dialog", {
    name: "/report wants to run reports/publish",
  });
}

function secretQuestion(page: Page): Locator {
  return page.getByRole("dialog", {
    name: "reports/publish needs REPORTS_TOKEN",
  });
}

async function answer(question: Locator, name: RegExp): Promise<void> {
  await expect(question).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    if ((await question.count()) > 0) {
      await question.getByRole("button", { name }).click({ timeout: 2000 });
    }
    await expect(question).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

function step(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function strip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

function taskRow(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .locator('[role="treeitem"][data-row-key^="task:"]');
}

function toolsUsed(page: Page): Locator {
  return page.getByRole("region", { name: /^Tools used/u });
}

async function publishedIn(app: ElectronApplication): Promise<string[]> {
  const file = join(await homeOf(app), "published");
  return existsSync(file)
    ? readFileSync(file, "utf8").trimEnd().split("\n")
    : [];
}

async function openPrompt(
  app: ElectronApplication,
  page: Page,
  { root }: ScriptRepo,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
}

async function submit(page: Page, text: string): Promise<void> {
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function launchReport(
  app: ElectronApplication,
  page: Page,
  platform: ScriptRepo,
): Promise<void> {
  await openPrompt(app, page, platform);
  await submit(page, "/report");
  await expect(launchQuestion(page, 2)).toBeVisible();
  await expect(
    launchQuestion(page, 2).getByRole("button", { name: /without/u }),
  ).toHaveCount(0);
  await answer(launchQuestion(page, 2), /^Trust and start/u);
  await expect(page).toHaveURL(STEP_URL);
}

async function openFlowTools(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
  await expect(page.getByRole("tab", { name: /^Tools/u })).toBeVisible();
}

async function openPublishStep(page: Page): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { name: /^publish/u })
    .getByRole("link")
    .first()
    .click();
}

async function retryPublishFromFlows(page: Page): Promise<void> {
  await openFlowTools(page);
  await openPublishStep(page);
  await page.getByRole("button", { name: "Retry" }).click();
  await page.goBack();
  await expect(page.getByRole("tab", { name: /^Tools/u })).toBeVisible();
}

test("a flow runs its tools, asks before the one that asks first, takes its secret and shows what it gave", async () => {
  const platform = repoWithTools();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launchReport(app, page, platform);

    await expect(runQuestion(page)).toContainText("nova", { timeout: 30_000 });
    await expect(runQuestion(page)).toContainText(
      "This step asks before each run.",
    );
    expect(await publishedIn(app)).toEqual([]);
    await answer(runQuestion(page), /^Run/u);
    await secretQuestion(page)
      .getByLabel("REPORTS_TOKEN")
      .fill("not-a-real-token");
    await answer(secretQuestion(page), /^Save and run/u);

    await expect(strip(page)).toContainText("Done", { timeout: 30_000 });
    await expect(step(page)).toContainText(
      "$ verdikt tool run reports/publish --client nova",
    );
    await expect(step(page)).toContainText("Uploaded the report of nova");
    await expect(step(page)).toContainText("exit 0");
    expect(await publishedIn(app)).toEqual(["nova"]);
    await expect(toolsUsed(page)).toContainText("reports/publish");
    await expect(toolsUsed(page)).toContainText("stats/count");
    await scanBothThemes(page);
  });
});

test("a tool step the person refuses fails without running, and Retry asks again", async () => {
  const platform = repoWithTools();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launchReport(app, page, platform);

    await answer(runQuestion(page), /^Run/u);
    await answer(secretQuestion(page), /^Don.t run/u);
    await expect(page.getByText("Step 2 failed")).toBeVisible();
    await expect(step(page)).toContainText("not run");
    await expect(step(page)).not.toContainText("Exited with code");
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Retry" }).click();
    await answer(runQuestion(page), /^Don.t run/u);
    await expect(page.getByText("Step 2 failed")).toBeVisible();
    await expect(step(page)).toContainText("You chose not to run it.");
    expect(await publishedIn(app)).toEqual([]);
  });
});

test("the question of a flow waits off its page, and stopping the flow refuses it", async () => {
  const platform = repoWithTools();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launchReport(app, page, platform);
    await expect(runQuestion(page)).toBeVisible({ timeout: 30_000 });
    const url = new URL(page.url()).pathname;
    await answer(runQuestion(page), /^Don.t run/u);
    await retryPublishFromFlows(page);

    await expect(taskRow(page)).toContainText("1", { timeout: 30_000 });
    await expect(runQuestion(page)).toHaveCount(0);
    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { name: /\/report/u })
      .last()
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Stop flow…" }).click();
    await page
      .getByRole("dialog", { name: "Stop /report?" })
      .getByRole("button", { name: "Stop flow" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${url}$`, "u"));
    await expect(runQuestion(page)).toHaveCount(0);
    await expect(step(page)).not.toContainText("running");
    expect(await publishedIn(app)).toEqual([]);
  });
});

test("archiving a task whose tool waits refuses the question, and its step is retried once restored", async () => {
  const platform = repoWithTools();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launchReport(app, page, platform);
    await expect(runQuestion(page)).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect(runQuestion(page)).toBeVisible({ timeout: 30_000 });
    await answer(runQuestion(page), /^Don.t run/u);
    await retryPublishFromFlows(page);
    await expect(taskRow(page)).toContainText("1", { timeout: 30_000 });

    await taskRow(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Archive/u })
      .click();
    await expect(taskRow(page)).toHaveCount(0);
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Task archived" })
      .getByRole("button", { name: "Undo" })
      .click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Worktree back at" }),
    ).toBeVisible({ timeout: 60_000 });

    await openPublishStep(page);
    await expect(runQuestion(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Retry" }).click();
    await answer(runQuestion(page), /^Don.t run/u);
    expect(await publishedIn(app)).toEqual([]);
  });
});

test("a launch asks once about the new tools of the branch: Cancel keeps the text, Start without them starts, and Trust and start is remembered", async () => {
  const platform = repoWithTools();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openPrompt(app, page, platform);

      await submit(page, "Compare the views");
      await expect(launchQuestion(page, 2)).toContainText("stats/count.sh");
      await expect(launchQuestion(page, 2)).toContainText("reports/publish.sh");
      await scanBothThemes(page);
      await answer(launchQuestion(page, 2), /^Cancel/u);
      await expect(prompt(page)).toHaveValue("Compare the views");
      await expect(taskRow(page)).toHaveCount(0);

      await page.keyboard.press("ControlOrMeta+Enter");
      await answer(launchQuestion(page, 2), /^Start without them/u);
      await expect(page).toHaveURL(SESSION_URL);

      await openNewTask(app, page);
      await submit(page, "Compare them again");
      await answer(launchQuestion(page, 2), /^Trust and start/u);
      await expect(page).toHaveURL(SESSION_URL);

      await openNewTask(app, page);
      await submit(page, "Compare them once more");
      await expect(page).toHaveURL(SESSION_URL);
      await expect(launchQuestion(page, 2)).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("a tool changed while the question of a launch is open is asked about again, and the answer to the old version starts nothing", async () => {
  const platform = repoWithTools();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openPrompt(app, page, platform);
      await submit(page, "Compare the views");
      await expect(launchQuestion(page, 2)).toBeVisible();

      put(
        platform.root,
        ".verdikt/tools/stats/count.sh",
        `${COUNT}echo "a second version" >&2\n`,
      );
      commitAll(platform.root, "change a tool");
      await answer(launchQuestion(page, 2), /^Trust and start/u);

      await expect(launchQuestion(page, 1)).toContainText("a second version");
      await expect(launchQuestion(page, 1)).toContainText(
        "A file changed, so nothing started.",
      );
      await expect(taskRow(page)).toHaveCount(0);
      await answer(launchQuestion(page, 1), /^Trust and start/u);
      await expect(page).toHaveURL(SESSION_URL);
    },
    { env: fakeClaude() },
  );
});
