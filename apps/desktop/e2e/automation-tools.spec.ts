import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const FLOW = `version: 2
description: Count the videos of a client
steps:
  - tool: stats/count
    id: count
`;

const scratch: ScriptRepo[] = [];

test.setTimeout(180_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function writeTool({ root }: ScriptRepo, line: string): void {
  put(
    root,
    ".verdikt/tools/stats/count.sh",
    `#!/usr/bin/env bash\n# Count the videos.\necho "${line}" >&2\n`,
  );
  commitAll(root, line);
}

function repoWithCountFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  put(platform.root, ".verdikt/flows/count-videos.yaml", FLOW);
  writeTool(platform, "12 videos");
  return platform;
}

function nav(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

function heldRun(page: Page): Locator {
  return page.getByRole("region", { name: "What this run waits for" });
}

function inList(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("link", { name: "Count videos", exact: true });
}

async function openAutomation(page: Page): Promise<void> {
  await nav(page, /^Automations/u).click();
  await inList(page).click();
}

test("an automation waits for the user when a tool of its flow changed, and the output of the tool is read once the run is archived", async () => {
  const platform = repoWithCountFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await nav(page, "Automations").click();
    await page.getByRole("link", { name: "New automation" }).click();
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/count-videos/u }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Count videos");
    await page.getByRole("button", { name: "Create" }).click();
    const question = page.getByRole("dialog", {
      name: "Trust 1 tool of this branch?",
    });
    await expect(question).toContainText("12 videos");
    await expect(async () => {
      if ((await question.count()) > 0) {
        await question
          .getByRole("button", { name: /^Trust and save/u })
          .click({ timeout: 2000 });
      }
      await expect(question).toHaveCount(0, { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await inList(page).click();

    const runs = page.getByRole("list", { name: "Runs" });
    writeTool(platform, "14 videos");
    await page.getByRole("button", { name: "Run now" }).click();
    await runs.getByRole("listitem").first().getByRole("link").click();

    await expect(heldRun(page)).toContainText(
      "A script changed since you approved it.",
    );
    await expect(heldRun(page)).toContainText("14 videos");
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Approve and run" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
    await openAutomation(page);
    await expect(runs.getByRole("listitem").first()).toContainText("Done");
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(runs.getByRole("listitem")).toHaveCount(2);
    await expect(runs.getByRole("listitem").first()).toContainText("Done");
    const latest = runs.getByRole("listitem").first().getByRole("link");
    await expect(latest).toHaveAttribute("href", /\/archived\/tasks\//u);
    await latest.click();
    await page
      .getByRole("list", { name: "Steps" })
      .getByRole("link", { name: /count/u })
      .click();

    const step = page.getByRole("main", { name: "Archived step" });
    await expect(step).toContainText("14 videos");
    await expect(step).toContainText("verdikt tool run stats/count");
    await expect(step).toContainText("exit 0");
    await scanBothThemes(page);
  });
});
