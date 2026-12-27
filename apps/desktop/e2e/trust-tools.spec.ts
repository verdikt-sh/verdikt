import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  chooseBranch,
  openNewTask,
  pressNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const FLOW_FILE = ".verdikt/flows/fetch-videos.yaml";
const TOOL_FILE = ".verdikt/tools/videos/fetch.sh";
const BRANCH = "sam/fetch-videos";

const FLOW = `version: 2
description: Fetch the videos of every client
steps:
  - tool: videos/fetch
    id: fetch
`;

const TRUSTING_FLOW = FLOW.replace("steps:", "trust-tools: true\nsteps:");

function toolSaying(text: string): string {
  return `#!/usr/bin/env bash\n# Fetch the videos.\necho "${text}" >&2\n`;
}

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function repoOnItsRemote(): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  put(made.root, FLOW_FILE, FLOW);
  put(made.root, TOOL_FILE, toolSaying("fetched by main"));
  commitAll(made.root, "add a flow that runs a tool");
  git(made.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  return made;
}

function repoWithABranchThatTrusts(): ScriptRepo {
  const made = repoOnItsRemote();
  git(made.root, "switch", "--quiet", "--create", BRANCH);
  put(made.root, FLOW_FILE, TRUSTING_FLOW);
  put(made.root, TOOL_FILE, toolSaying("fetched by the branch"));
  commitAll(made.root, "let the flow trust its tools");
  git(made.root, "switch", "--quiet", "main");
  return made;
}

function flowQuestion(page: Page): Locator {
  return page.getByRole("dialog", {
    name: "Let /fetch-videos trust its tools?",
  });
}

function toolQuestion(page: Page): Locator {
  return page.getByRole("dialog", { name: "Trust 1 tool of this branch?" });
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

function tasks(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 });
}

async function launchFlow(
  app: ElectronApplication,
  page: Page,
  from: string | null,
): Promise<void> {
  await pressNewTask(app);
  if (from !== null) await chooseBranch(page, from);
  await page.getByRole("option", { name: /^\/fetch-videos/u }).click();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Launch/u }).click();
}

async function openFlow(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
  await page.getByRole("link", { name: "/fetch-videos" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "/fetch-videos" }),
  ).toBeVisible();
}

test("the flow of a colleague that trusts its tools asks once for its version, and the flow of main still asks about its tool", async () => {
  const platform = repoWithABranchThatTrusts();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await launchFlow(app, page, BRANCH);
    await expect(flowQuestion(page)).toContainText(
      `Verdikt Test changed this file on ${BRANCH}. Its trust-tools line is not on main yet.`,
    );
    await expect(flowQuestion(page)).toContainText(FLOW_FILE);
    await expect(flowQuestion(page)).toContainText("trust-tools: true");
    await expect(flowQuestion(page)).toContainText("videos/fetch.sh");
    await scanBothThemes(page);
    await answer(flowQuestion(page), /^Ask me for its tools/u);
    await expect(toolQuestion(page)).toContainText("fetched by the branch");
    await answer(toolQuestion(page), /^Cancel/u);
    await expect(tasks(page)).toHaveCount(0);

    await page.getByRole("button", { name: /^Launch/u }).click();
    await answer(flowQuestion(page), /^Trust and start/u);
    await expect(step(page)).toContainText("fetched by the branch", {
      timeout: 30_000,
    });
    await expect(step(page)).toContainText("exit 0");

    await launchFlow(app, page, BRANCH);
    await expect(tasks(page)).toHaveCount(2);
    await expect(step(page)).toContainText("exit 0", { timeout: 30_000 });

    await launchFlow(app, page, "origin/main");
    await expect(toolQuestion(page)).toContainText("fetched by main");
    await answer(toolQuestion(page), /^Trust and start/u);
    await expect(step(page)).toContainText("fetched by main", {
      timeout: 30_000,
    });
  });
});

test("a trust-tools line added on this computer shows on the page of the flow, and is asked about once", async () => {
  const platform = repoOnItsRemote();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await openFlow(page);
    await expect(page.getByText(/^Trusts its tools/u)).toHaveCount(0);

    put(platform.root, FLOW_FILE, TRUSTING_FLOW);
    const changes = page.getByRole("region", { name: "Local changes" });
    await expect(
      changes.getByRole("note", { name: "What changed" }),
    ).toHaveText("Now trusts its tools");
    await changes.getByRole("button", { name: "Text diff" }).click();
    await expect(changes).toContainText("trust-tools: true");
    await scanBothThemes(page);

    const launchLocal = async (): Promise<void> => {
      await pressNewTask(app);
      await page.getByRole("option", { name: /^\/fetch-videos/u }).click();
      await page.keyboard.press("Enter");
      const local = page
        .getByRole("group", { name: "Run from" })
        .getByRole("button", { name: /differs/u });
      await local.click();
      await expect(local).toHaveAttribute("aria-current", "page");
      await page.getByRole("button", { name: /^Launch/u }).click();
    };
    await launchLocal();
    await expect(flowQuestion(page)).toContainText(
      "This line is in your local changes. It is not on main yet.",
    );
    await answer(flowQuestion(page), /^Trust and start/u);
    await expect(step(page)).toContainText("exit 0", { timeout: 30_000 });

    await launchLocal();
    await expect(tasks(page)).toHaveCount(2);
    await expect(step(page)).toContainText("exit 0", { timeout: 30_000 });
  });
});
