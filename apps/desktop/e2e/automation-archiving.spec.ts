import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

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
import { seedRuns } from "./seed-automations.js";
import { reopenApp } from "./server-screen.js";
import { resize } from "./shots.js";

const FLOW = `version: 2
description: Check the links of the site
steps:
  - run: ./scripts/collect.sh
    id: collect
`;

const MANY_RUNS = 1200;

const STAMP = /\d{4}-\d{2}-\d{2} \d{2}h\d{2}m/u;

const scratch: ScriptRepo[] = [];

test.setTimeout(180_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithCheckFlow(failing: string): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const script = join(platform.root, "scripts", "collect.sh");
  const flow = join(platform.root, ".verdikt", "flows", "check-links.yaml");
  for (const file of [script, flow]) {
    mkdirSync(dirname(file), { recursive: true });
  }
  writeFileSync(script, `#!/bin/sh\n[ ! -e '${failing}' ]\n`);
  chmodSync(script, 0o755);
  writeFileSync(flow, FLOW);
  commitAll(platform.root, "add the check flow");
  return platform;
}

function nav(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

function runs(page: Page): Locator {
  return page.getByRole("list", { name: "Runs" }).getByRole("listitem");
}

function tasksInSidebar(page: Page): Locator {
  return page.getByRole("tree").getByRole("treeitem", { name: STAMP });
}

function archived(page: Page): Locator {
  return page.getByRole("list", { name: "Archived" });
}

function breadcrumb(page: Page): Locator {
  return page.getByRole("navigation", { name: "Breadcrumb" });
}

function inList(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("link", { name: "Check links", exact: true });
}

async function openAutomation(page: Page): Promise<void> {
  await nav(page, /^Automations/u).click();
  await inList(page).click();
}

async function createAutomation(
  app: ElectronApplication,
  root: string,
): Promise<Page> {
  const page = await app.firstWindow();
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await nav(page, "Automations").click();
  await page.getByRole("link", { name: "New automation" }).click();
  await page.getByRole("combobox", { name: "Flow" }).click();
  await page.getByRole("option", { name: /^\/check-links/u }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Check links");
  await page.getByRole("button", { name: "Create" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Trust and save/u })
    .click();
  await expect(inList(page)).toBeVisible();
  return page;
}

test("a run that succeeds archives its task, opens read-only and stays once restored; a failed one waits for the next success", async () => {
  const failing = test.info().outputPath("failing");
  const platform = repoWithCheckFlow(failing);
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await createAutomation(app, platform.root);
    await openAutomation(page);
    const runNow = page.getByRole("button", { name: "Run now" });

    await runNow.click();
    await expect(runs(page)).toHaveCount(1);
    await expect(runs(page).first()).toContainText("Done");
    await expect(runs(page).first().getByRole("link")).toHaveAttribute(
      "href",
      /\/archived\/tasks\/[0-9a-f-]{36}\?from=automation$/u,
    );
    await expect(tasksInSidebar(page)).toHaveCount(0);

    await runs(page).first().getByRole("link").click();
    await expect(
      page.getByRole("main", { name: "Archived task" }),
    ).toContainText("Started by the Check links automation");
    await expect(breadcrumb(page)).toHaveText(
      /^Automations\/Check links\/\d{4}-\d{2}-\d{2} \d{2}h\d{2}m/u,
    );
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
    await expect(tasksInSidebar(page)).toHaveCount(1);

    writeFileSync(failing, "");
    await openAutomation(page);
    await runNow.click();
    await expect(runs(page).first()).toContainText("Failed at step 1");
    await expect(tasksInSidebar(page)).toHaveCount(2);

    rmSync(failing);
    await runNow.click();
    await expect(runs(page)).toHaveCount(3);
    await expect(runs(page).first()).toContainText("Done");
    await expect(tasksInSidebar(page)).toHaveCount(1);
    await expect(runs(page).nth(1)).toContainText("Failed at step 1");
    await expect(runs(page).nth(1).getByRole("link")).toHaveAttribute(
      "href",
      /\/archived\/tasks\//u,
    );

    await nav(page, "Archived").click();
    await expect(
      archived(page).getByRole("button", { name: /Check links/u }),
    ).toContainText("Check links");
    await expect(archived(page)).toContainText("2 runs");
  });
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await openAutomation(page);
    await runs(page).first().waitFor();
    await expect(tasksInSidebar(page)).toHaveCount(1);
  });
});

test("the Archived page unfolds the runs of an automation, finds one by its date, and comes back where it was", async () => {
  const platform = repoWithCheckFlow(test.info().outputPath("failing"));
  const userData = test.info().outputPath("user-data");
  await withApp(userData, (app) => createAutomation(app, platform.root));
  seedRuns(userData, {
    automation: "Check links",
    count: MANY_RUNS,
    archived: true,
    failedEvery: 5,
  });
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await nav(page, "Archived").click();
    const list = archived(page);
    const automation = list.getByRole("button", { name: /Check links/u });
    const links = list.getByRole("link");
    await expect(automation).toHaveAttribute("aria-expanded", "false");
    await expect(links).toHaveCount(0);
    await expect(list.getByRole("heading")).toHaveText(["Automations 1"]);

    await automation.focus();
    await page.keyboard.press("Enter");
    await expect(links.first()).toContainText(STAMP);
    await expect(list).toContainText("Done · 1 document");
    await expect(list).toContainText("Failed at step 1");
    await scanBothThemes(page);
    await page.keyboard.press("ArrowLeft");
    await expect(links).toHaveCount(0);

    await page.getByRole("button", { name: "Automations" }).click();
    await expect(links.first()).toBeVisible();
    await list.evaluate((element) => {
      element.scrollTop = element.scrollHeight / 2;
    });
    await expect(links.first()).toBeVisible();
    expect(await links.count()).toBeLessThan(50);

    const middle = links.nth(Math.floor((await links.count()) / 2));
    const stamp = STAMP.exec((await middle.textContent()) ?? "")?.[0] ?? "";
    const opened = links.filter({ hasText: stamp });
    await opened.scrollIntoViewIfNeeded();
    const offset = await list.evaluate((element) => element.scrollTop);
    await opened.click();
    await expect(breadcrumb(page)).toHaveText(`Archived/Check links/${stamp}`);
    await breadcrumb(page).getByRole("link", { name: "Archived" }).click();
    await expect(opened).toBeVisible();
    expect(await list.evaluate((element) => element.scrollTop)).toBe(offset);

    await page
      .getByRole("textbox", { name: "Search archived" })
      .fill(stamp.slice(0, 10));
    await expect(links).toHaveCount(1);
    await expect(links).toContainText(stamp);

    await resize(app, 360);
    await page.setViewportSize({ width: 360, height: 820 });
    await expect(links).toBeVisible();
    expect(
      await list.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBe(0);
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});
