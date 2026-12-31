import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { fakeClaude } from "./fake-claude.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  menuButton,
  openNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { putBackSchedule } from "./seed-automations.js";
import { seedTasks } from "./seed-tasks.js";
import { reopenApp } from "./server-screen.js";
import { claudeStarts } from "./session-screen.js";
import { resize } from "./shots.js";

const REPORT = `version: 2
description: Write the report of a client
steps:
  - run: ./scripts/collect.sh
    id: collect
  - ask: Is the report right?
    id: approve
`;

const STAMP = String.raw`\d{4}-\d{2}-\d{2} \d{2}h\d{2}m`;

const HELD_RUN = new RegExp(
  `^${STAMP}, Not started: collect\\.sh changed`,
  "u",
);

const ASKING_RUN = new RegExp(`^${STAMP}, Waits for you`, "u");

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writeScript({ root }: ScriptRepo, line: string): void {
  const script = join(root, "scripts", "collect.sh");
  mkdirSync(dirname(script), { recursive: true });
  writeFileSync(script, `#!/bin/sh\necho ${line}\n`);
  chmodSync(script, 0o755);
}

function flowFile({ root }: ScriptRepo): string {
  return join(root, ".verdikt", "flows", "report.yaml");
}

function writeFlow(platform: ScriptRepo): void {
  mkdirSync(dirname(flowFile(platform)), { recursive: true });
  writeFileSync(flowFile(platform), REPORT);
}

function repoWithReportFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeScript(platform, "collected");
  writeFlow(platform);
  commitAll(platform.root, "add the report flow");
  return platform;
}

function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function row(page: Page, name: RegExp | string): Locator {
  return tree(page).getByRole("treeitem", { name });
}

function automationRow(page: Page): Locator {
  return row(page, /^Report/u);
}

function heldPage(page: Page): Locator {
  return page.getByRole("region", { name: "What this run waits for" });
}

async function scheduleReport(
  app: ElectronApplication,
  platform: ScriptRepo,
): Promise<Page> {
  const page = await app.firstWindow();
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Automations" })
    .click();
  await page.getByRole("link", { name: "New automation" }).click();
  await page.getByRole("combobox", { name: "Flow" }).click();
  await page.getByRole("option", { name: /^\/report/u }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Trust and save/u })
    .click();
  await expect(automationRow(page).getByRole("link")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Report" })).toBeChecked();
  return page;
}

async function expectRunOpen(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Report · / }),
  ).toBeVisible();
}

test("a run stands under its automation and never under Tasks, and the groups stay folded after a reload", async () => {
  const platform = repoWithReportFlow();
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    await scheduleReport(app, platform);
  });
  seedTasks(userData, [{ title: "Search in the settings" }]);
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await expect(row(page, "Tasks 1")).toBeVisible();
    await expect(row(page, "Automations 1")).toBeVisible();
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { underTasks: seen });
      new MutationObserver(() => {
        for (const item of document.querySelectorAll('[role="treeitem"]')) {
          const name = item.getAttribute("aria-label") ?? "";
          if (name.startsWith("Report · ")) seen.push(name);
        }
      }).observe(document.body, { childList: true, subtree: true });
    });

    await automationRow(page).getByRole("link").click();
    await page.getByRole("button", { name: "Run now" }).click();
    const run = row(page, ASKING_RUN);
    await expect(run).toHaveAttribute("aria-level", "2");
    await expect(row(page, "Tasks 1")).toBeVisible();
    expect(
      await page.evaluate(() => Reflect.get(window, "underTasks")),
    ).toEqual([]);
    await scanBothThemes(page);

    await run.click();
    await expectRunOpen(page);
    await expect(run).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("link", { name: "Started by the Report automation" }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Breadcrumb" }),
    ).toHaveText(new RegExp(`^Automations/Report/${STAMP}$`, "u"));
    await scanBothThemes(page);

    await automationRow(page).getByTestId("chevron").click();
    await expect(run).toHaveCount(0);
    await expect(
      automationRow(page).getByRole("img", { name: "A run waits for you" }),
    ).toBeVisible();
    await expect(automationRow(page)).toHaveAttribute("aria-selected", "true");
    await row(page, "Tasks 1").click();
    await expect(row(page, "Search in the settings, off")).toHaveCount(0);
    await page.reload();
    await expect(automationRow(page)).toHaveAttribute("aria-expanded", "false");
    await expect(row(page, "Tasks 1")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await row(page, "Automations 1").click();
    await expect(automationRow(page)).toHaveCount(0);
    await expect(
      row(page, /^Automations 1/u).getByRole("img", {
        name: "A run waits for you",
      }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await tree(page).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await expect(run).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(run).toHaveAttribute("aria-selected", "true");
    await run.click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "Archive" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toHaveCount(0);
  });
});

test("a held run shows what changed, and is skipped", async () => {
  const platform = repoWithReportFlow();
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    await scheduleReport(app, platform);
  });
  writeScript(platform, "changed once");
  putBackSchedule(userData, { automation: "Report", days: 4 });
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await row(page, HELD_RUN).click();
    await expect(heldPage(page)).toContainText(
      "A script changed since you approved it.",
    );
    await expect(heldPage(page)).toContainText("echo changed once");
    await expect(row(page, HELD_RUN)).toHaveAttribute("aria-selected", "true");
    await scanBothThemes(page);
    await resize(app, 360);
    await page.setViewportSize({ width: 360, height: 820 });
    expect(
      await page
        .getByRole("main", { name: "Run" })
        .evaluate((main) => main.scrollWidth - main.clientWidth),
    ).toBe(0);
    await page.getByRole("button", { name: "Skip this run" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Report" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Runs" }).getByRole("listitem").first(),
    ).toContainText("Skipped by you");
  });
});

test("a held run is approved up to its task, even when its script changes twice", async () => {
  const platform = repoWithReportFlow();
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    await scheduleReport(app, platform);
  });
  writeScript(platform, "changed once");
  putBackSchedule(userData, { automation: "Report", days: 4 });
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await row(page, HELD_RUN).click();
    await expect(heldPage(page)).toContainText("echo changed once");
    writeScript(platform, "changed twice");
    await page.getByRole("button", { name: "Approve and run" }).click();
    await expect(heldPage(page)).toContainText(
      "It changed again after you read it.",
    );
    await expect(heldPage(page)).toContainText("echo changed twice");
    await expect(page).toHaveURL(/\/automations\/[\w-]+\/runs\/[\w-]+$/u);

    await page.getByRole("button", { name: "Approve and run" }).click();
    await expectRunOpen(page);
    await expect(row(page, ASKING_RUN)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

test("a paused automation carries its triangle until what it lacks is back", async () => {
  const platform = repoWithReportFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await scheduleReport(app, platform);
    const main = page.getByTestId("main");
    const triangle = automationRow(page).getByRole("img", {
      name: "Paused: needs platform",
    });
    const toLookAt = page.getByRole("link", {
      name: "Automations 1 to look at",
    });

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    await main.getByRole("button", { name: "Actions of platform" }).click();
    await page.getByRole("menuitem", { name: "Disconnect repository" }).click();
    await expect(triangle).toBeVisible();
    await toLookAt.click();
    await expect(main).toContainText("Needs platform");
    await automationRow(page).getByRole("link").click();
    await expect(main).toContainText("The repository platform is not on");
    await scanBothThemes(page);

    await main.getByRole("button", { name: "Add repository" }).click();
    await expect(triangle).toHaveCount(0);
    await expect(toLookAt).toHaveCount(0);
    await expect(main).not.toContainText("The repository platform is not on");
  });
});

test("an automation keeps the agent chosen in its form, which plays the step that names none", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const skill = join(platform.root, ".claude", "skills", "tidy");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Tidy the changelog.\n");
  mkdirSync(dirname(flowFile(platform)), { recursive: true });
  writeFileSync(flowFile(platform), "version: 2\nsteps:\n  - skill: tidy\n");
  commitAll(platform.root, "add the tidy flow");
  const claude = fakeClaude();
  const codex = fakeCodex(
    { reply: "Tidied.\n<verdikt-step-done/>", outputs: {} },
    { trusts: platform.root },
  );
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Automations" })
        .click();
      await page.getByRole("link", { name: "New automation" }).click();
      await page.getByRole("combobox", { name: "Flow" }).click();
      await page.getByRole("option", { name: /^\/report/u }).click();
      await page
        .getByRole("textbox", { name: "What should it work on?" })
        .fill("The last week");
      await expect(menuButton(page, "Agent")).toHaveAccessibleName(
        "Agent: Claude Code",
      );
      await menuButton(page, "Agent").click();
      await page.getByRole("menuitemradio", { name: /^Codex/u }).click();
      await expect(menuButton(page, "Agent")).toHaveAccessibleName(
        "Agent: Codex",
      );
      await scanBothThemes(page);
      await page.getByRole("button", { name: "Create" }).click();
      await automationRow(page).getByRole("link").click();
      await page.getByRole("button", { name: "Run now" }).click();

      await expect.poll(() => codexRuns().length).toBe(1);
      const [run] = codexRuns();
      expect(run?.args).not.toContain("exec");
      expect(run?.args.at(-1)).toContain("The last week");
      expect(claudeStarts()).toHaveLength(0);
    },
    { env: { ...claude, PATH: [codex, claude.PATH ?? ""].join(":") } },
  );
});
