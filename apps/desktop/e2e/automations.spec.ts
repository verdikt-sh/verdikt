import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaude, fakeClaudeState } from "./fake-claude.js";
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

const REPORT = `version: 2
description: Write the report of a client
inputs:
  client:
    type: choice
    label: Client
    options: [acme, nova]
    required: true
steps:
  - run: ./scripts/collect.sh
    id: collect
  - ask: Is the report right?
    id: approve
`;

const DIGEST = `description: Sum up the tickets
steps:
  - skill: digest
`;

const DIGEST_SKILL = `---
description: Sums up the tickets
---
Sum up what you are given.
`;

const OLDER_RUNS = 120;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithReportFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const script = join(platform.root, "scripts", "collect.sh");
  const flow = join(platform.root, ".verdikt", "flows", "report.yaml");
  for (const file of [script, flow]) {
    mkdirSync(dirname(file), { recursive: true });
  }
  writeFileSync(script, "#!/bin/sh\necho collected\n");
  chmodSync(script, 0o755);
  writeFileSync(flow, REPORT);
  commitAll(platform.root, "add the report flow");
  return platform;
}

function repoWithDigestFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const flow = join(platform.root, ".verdikt", "flows", "digest.yaml");
  const skill = join(platform.root, ".claude", "skills", "digest", "SKILL.md");
  for (const file of [flow, skill]) {
    mkdirSync(dirname(file), { recursive: true });
  }
  writeFileSync(flow, DIGEST);
  writeFileSync(skill, DIGEST_SKILL);
  commitAll(platform.root, "add the digest flow");
  return platform;
}

function nav(page: Page, name: RegExp | string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

function row(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Automations" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

function automationLink(page: Page, name: string): Locator {
  return page.getByTestId("main").getByRole("link", { name, exact: true });
}

async function trustAndSave(page: Page): Promise<void> {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Trust and save/u })
    .click();
}

test("an automation is created, changed, turned off, run now up to its task, and deleted", async () => {
  const platform = repoWithReportFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await nav(page, "Automations").click();
    await expect(page.getByText("No automations yet")).toBeVisible();
    await scanBothThemes(page);

    await page.getByRole("link", { name: "New automation" }).click();
    const cron = page.getByRole("textbox", { name: "Cron" });
    const repeat = page.getByRole("combobox", { name: "Repeat" });
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/report/u }).click();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Report",
    );
    await expect(
      page.getByText(/^This flow asks you a question at step 2\./u),
    ).toBeVisible();
    await repeat.click();
    await page.getByRole("option", { name: "Every day" }).click();
    await page.getByLabel("At", { exact: true }).fill("07:15");
    await expect(cron).toHaveValue("15 7 * * *");
    await cron.fill("61 7 * * *");
    await expect(page.getByText(/^"61" is not a valid minute/u)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();
    await scanBothThemes(page);
    await cron.fill("*/20 9-17 * * 1-5");
    await expect(repeat).toHaveText("Custom");
    await expect(page.getByText(/^Next runs: /u)).toBeVisible();
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("radio", { name: "acme" })).toBeFocused();
    await page.getByRole("radio", { name: "acme" }).click();
    await page.getByRole("button", { name: "Create" }).click();
    await trustAndSave(page);

    await expect(row(page, "Report")).toContainText("No run yet");
    await scanBothThemes(page);
    const toggle = page.getByRole("switch", { name: "Report" });
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(row(page, "Report")).toContainText("Off");
    await toggle.click();
    await expect(toggle).toBeChecked();

    await automationLink(page, "Report").click();
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByRole("radio", { name: "acme" })).toBeChecked();
    await page.getByRole("textbox", { name: "Name" }).fill("Client report");
    await cron.fill("0 8 * * 1-5");
    await expect(repeat).toHaveText("Weekdays");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Client report" }),
    ).toBeVisible();
    await expect(page.getByText("Weekdays at 08:00")).toBeVisible();

    await page.getByRole("button", { name: "Run now" }).click();
    const run = page.getByRole("list", { name: "Runs" }).getByRole("link");
    await expect(run).toContainText("Waits for you: is the report right?");
    await expect(nav(page, "Automations 1 to look at")).toBeVisible();
    await scanBothThemes(page);
    await run.click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
    await expect(
      page.getByRole("heading", { level: 1, name: /^Client report · / }),
    ).toBeVisible();

    await nav(page, "Flows").click();
    await page.getByRole("link", { name: /^\/report/u }).click();
    const section = page.getByRole("region", { name: "Automations" });
    await expect(section.getByRole("listitem")).toContainText("Client report");
    await section.getByRole("link", { name: "Schedule" }).click();
    await expect(page.getByRole("combobox", { name: "Flow" })).toHaveText(
      "/report",
    );
    await page.getByRole("button", { name: "Cancel" }).click();

    const main = page.getByTestId("main");
    await main.getByRole("link", { name: "Client report" }).click();
    await main.getByRole("button", { name: "More" }).click();
    await page
      .getByRole("menuitem", { name: "Delete this automation…" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Delete/u })
      .click();
    await expect(page.getByText("No automations yet")).toBeVisible();
  });
});

test("an automation gives its text to the flow it starts", async () => {
  const platform = repoWithDigestFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await nav(page, "Automations").click();
      await page.getByRole("link", { name: "New automation" }).click();
      await page.getByRole("combobox", { name: "Flow" }).click();
      await page.getByRole("option", { name: /^\/digest/u }).click();
      const text = page.getByRole("textbox", {
        name: /What should it work on/u,
      });
      await expect(text).toBeVisible();
      await page.getByRole("button", { name: "Create" }).click();
      await expect(
        page.getByText("Say what /digest should work on."),
      ).toBeVisible();
      await expect(text).toBeFocused();
      await scanBothThemes(page);
      await text.fill("the tickets of last week");
      await page.getByRole("button", { name: "Create" }).click();

      await automationLink(page, "Digest").click();
      await expect(page.getByText("the tickets of last week")).toBeVisible();
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(text).toHaveValue("the tickets of last week");
      await text.fill("the tickets of this week");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByRole("button", { name: "Run now" }).click();
      await page.getByRole("list", { name: "Runs" }).getByRole("link").click();

      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
      await expect
        .poll(() =>
          reportedArgv(fakeClaudeState())
            .flatMap(({ args }) => args)
            .join("\n"),
        )
        .toContain("the tickets of this week");
    },
    { env: fakeClaude() },
  );
});

test("the history of an automation reads its older runs while the user scrolls, at 360 px too", async () => {
  const platform = repoWithReportFlow();
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await nav(page, "Automations").click();
    await page.getByRole("link", { name: "New automation" }).click();
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/report/u }).click();
    await page.getByRole("radio", { name: "acme" }).click();
    await page.getByRole("button", { name: "Create" }).click();
    await trustAndSave(page);
    await expect(row(page, "Report")).toContainText("No run yet");
    await expect(automationLink(page, "Report")).toBeVisible();
  });
  seedRuns(userData, { automation: "Report", count: OLDER_RUNS });
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await nav(page, "Automations").click();
    await automationLink(page, "Report").click();
    const list = page.getByRole("list", { name: "Runs" });
    await expect(list.getByRole("listitem").first()).toContainText("Yesterday");
    await expect(page.getByRole("region", { name: "Runs" })).toContainText(
      String(OLDER_RUNS),
    );
    await expect(page.getByText("The first run")).toHaveCount(0);
    await list.hover();
    await expect(async () => {
      await page.mouse.wheel(0, 2000);
      await expect(page.getByText("The first run")).toBeVisible({
        timeout: 500,
      });
    }).toPass();
    await expect(list.getByRole("listitem")).not.toHaveCount(OLDER_RUNS);
    await expectNoAccessibilityViolations(page, { electron: true });

    await resize(app, 360);
    await page.setViewportSize({ width: 360, height: 820 });
    const overflow = await page
      .getByRole("main", { name: "Automation" })
      .evaluate((main) => main.scrollWidth - main.clientWidth);
    expect(overflow).toBe(0);
    await expect(page.getByRole("button", { name: "Run now" })).toBeVisible();
  });
});
