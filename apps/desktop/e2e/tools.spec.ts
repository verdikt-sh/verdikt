import {
  appendFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { installFakeOpen } from "./fake-open.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";

const ADD = `#!/usr/bin/env bash
# Add a client to the list.
#
# inputs:
#   name: { type: text, required: true, description: The name of the company }
#   seats: { type: number, min: 1, max: 50 }
# confirm: true

echo added
`;

const FIND = `#!/usr/bin/env bash
# Find a client by name.

echo found
`;

const BROKEN = `#!/usr/bin/env bash
# Fetch a video.
#
# inputs: [

echo fetched
`;

const COUNT = `#!/usr/bin/env bash
# Count the clients of a plan.
# inputs:
#   plan: { type: text, required: true }
# outputs: [count]
echo "asking for $2" >&2
if [ "$2" = "none" ]; then echo "No such plan" >&2; exit 2; fi
echo "{\\"count\\": 3, \\"plan\\": \\"$2\\"}"
`;

const SLOW = `#!/usr/bin/env bash
# Take its time.

echo "still here" >&2
sleep 60
`;

const PUBLISH = `#!/usr/bin/env bash
# Publish with a key.
#
# secrets: [NORTHWIND_KEY]

if [ -z "$NORTHWIND_KEY" ]; then exit 3; fi
echo published
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writeTool(folder: string, file: string, text: string): string {
  const path = join(folder, ".verdikt", "tools", file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
  return path;
}

async function openTools(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
  await page.getByRole("tab", { name: /^Tools/u }).click();
}

async function openTool(page: Page, name: string): Promise<Locator> {
  await openTools(page);
  await page
    .getByRole("list", { name: "platform" })
    .getByRole("link", { name: new RegExp(`^${name}`, "u") })
    .click();
  return page.getByRole("form", { name: `Run ${name}` });
}

function resultOf(page: Page): Locator {
  return page.getByRole("region", { name: /^Result/u });
}

test("the Tools tab lists the tools of a repo by folder, shows one with its form and its script, and follows the files on disk", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const add = writeTool(platform.root, "clients/add.sh", ADD);
  writeTool(platform.root, "videos/fetch.sh", BROKEN);
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      await openTools(page);
      const list = page.getByRole("list", { name: "platform" });
      const row = list.getByRole("link", { name: /^add/u });
      await expect(row).toContainText("Asks first");
      await expect(row).toContainText("Add a client to the list.");
      await expect(list.getByRole("link", { name: /^fetch/u })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Tools 2" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expectNoAccessibilityViolations(page, { electron: true });

      writeTool(platform.root, "clients/find.sh", FIND);
      await expect(list.getByRole("link", { name: /^find/u })).toContainText(
        "Find a client by name.",
      );
      writeTool(await homeOf(app), "tidy.sh", FIND);
      await expect(
        page
          .getByRole("list", { name: "Personal" })
          .getByRole("link", { name: /^tidy/u }),
      ).toBeVisible();

      await row.click();
      await expect(
        page.getByRole("heading", { level: 1, name: "clients/add" }),
      ).toBeVisible();
      const form = page.getByRole("form", { name: "Run clients/add" });
      await form.getByRole("textbox", { name: "name" }).fill("Northwind");
      await expect(form).toContainText("From 1 to 50");
      await expect(
        form.getByRole("button", { name: /^Trust and run/u }),
      ).toBeEnabled();
      const script = page.getByRole("document", { name: /^add\.sh/u });
      await expect(script).toContainText("echo added");
      await expectNoAccessibilityViolations(page, { electron: true });

      writeFileSync(add, ADD.replace("echo added", "echo added twice"));
      await expect(script).toContainText("echo added twice");
      await expect(form.getByRole("textbox", { name: "name" })).toHaveValue(
        "Northwind",
      );

      await page.getByRole("button", { name: /^Open in /u }).click();
      await expect.poll(() => fake.calls().length).toBe(1);
      expect(realpathSync(fake.calls()[0]?.at(-1) ?? "")).toBe(
        realpathSync(add),
      );
    },
    { env: fake.env },
  );
});

test("a tool is found from the command menu, and deleted with its file from its page", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const add = writeTool(platform.root, "clients/add.sh", ADD);
  writeTool(platform.root, "clients/find.sh", FIND);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await openTools(page);
    const list = page.getByRole("list", { name: "platform" });
    await expect(list.getByRole("link", { name: /^add/u })).toBeVisible();

    await sendKeys(app, shortcut("command-menu"));
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await menu.getByRole("combobox").fill("clients/add");
    await menu
      .getByRole("group", { name: "Tools" })
      .getByRole("option", { name: /clients\/add/u })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "clients/add" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete this tool…" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete clients/add?" });
    await expect(dialog).toContainText("clients/add.sh is deleted");
    await expectNoAccessibilityViolations(page, { electron: true });
    await dialog.getByRole("button", { name: /^Delete/u }).click();

    await expect(list.getByRole("link", { name: /^find/u })).toBeVisible();
    await expect(list.getByRole("link", { name: /^add/u })).toHaveCount(0);
    await expect.poll(() => existsSync(add)).toBe(false);
  });
});

test("a tool runs from its page once trusted, says what it gave and why it failed, and keeps its runs", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const count = writeTool(platform.root, "count.sh", COUNT);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const form = await openTool(page, "count");
    const plan = form.getByRole("textbox", { name: "plan" });

    const trust = page.getByRole("region", { name: /^What you trust/u });
    await expect(trust).toHaveCount(0);
    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expect(trust).toContainText("echo");
    await expectNoAccessibilityViolations(page, { electron: true });
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expect(trust).toHaveCount(0);

    await plan.fill("pro plan");
    await form.getByRole("button", { name: /^Trust and run/u }).click();
    const result = resultOf(page);
    await expect(result).toContainText("Passed");
    await expect(result).toContainText("count3");
    await expect(result).toContainText("planpro plan");
    await expect(form.getByRole("button", { name: /^Run/u })).toBeEnabled();
    await expectNoAccessibilityViolations(page, { electron: true });

    await plan.fill("none");
    await plan.press("Enter");
    await expect(result).toContainText("Failed");
    await expect(result.getByRole("alert")).toContainText("No such plan");
    await result.getByRole("button", { name: "Log" }).click();
    await expect(result.getByRole("log")).toContainText("asking for none");
    await expectNoAccessibilityViolations(page, { electron: true });

    const runs = page.getByRole("list", { name: "Last runs" });
    await expect(runs.getByRole("button")).toHaveCount(2);
    await runs.getByRole("button", { name: /pro plan/u }).click();
    await expect(result).toContainText("count3");
    await expect(plan).toHaveValue("pro plan");

    appendFileSync(count, "echo changed >&2\n");
    await expect(
      page.getByRole("region", { name: /^What changed/u }),
    ).toContainText("echo changed");
    await form.getByRole("button", { name: /^Trust and run/u }).click();
    await expect(runs.getByRole("button")).toHaveCount(3);
    await expect(
      page.getByRole("region", { name: /^What changed/u }),
    ).toHaveCount(0);

    await openTools(page);
    await expect(
      page
        .getByRole("list", { name: "platform" })
        .getByRole("link", { name: /^count/u }),
    ).toContainText("now");
  });
});

test("a run goes on while its page is left, its header breaks and its file goes, and Stop ends it", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const slow = writeTool(platform.root, "slow.sh", SLOW);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const form = await openTool(page, "slow");
    await form.getByRole("button", { name: /^Trust and run/u }).click();
    const result = resultOf(page);
    await expect(result).toContainText("Running");
    await result.getByRole("button", { name: "Log" }).click();
    await expect(result.getByRole("log")).toContainText("still here");

    await openTool(page, "slow");
    await expect(result).toContainText("Running");
    const stop = form.getByRole("button", { name: "Stop" });
    writeFileSync(slow, BROKEN);
    await expect(page.getByRole("region", { name: "Problem" })).toBeVisible();
    await expect(stop).toBeEnabled();
    rmSync(slow);
    await expect(page.getByText("This tool does not exist")).toBeVisible();
    await stop.click();
    await expect(result).toContainText("Stopped");
    writeTool(platform.root, "slow.sh", SLOW);
    await expect(form.getByRole("button", { name: /^Run/u })).toBeEnabled();
  });
});

test("a tool asks for the key it misses once, keeps it, and its trust is taken back from the settings", async () => {
  const value = "planted-tool-key-0001";
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeTool(platform.root, "publish.sh", PUBLISH);
  writeTool(platform.root, "_api.sh", "echo a helper\n");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const form = await openTool(page, "publish");
    const run = form.getByRole("button", { name: /^Save, trust and run/u });
    await expect(run).toBeDisabled();
    const trust = page.getByRole("region", { name: /^What you trust/u });
    await expect(trust).toContainText("echo a helper");
    await expectNoAccessibilityViolations(page, { electron: true });
    await form.getByLabel(/^NORTHWIND_KEY/u).fill(value);
    await run.click();
    await expect(resultOf(page)).toContainText("published");
    await expect(form).toContainText(
      "NORTHWIND_KEY comes from Settings › Secrets",
    );
    await expect(trust).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(value);

    await openTool(page, "publish");
    const given = form.getByRole("textbox", { name: "Arguments" });
    await given.fill(value);
    await form.getByRole("button", { name: /^Run/u }).click();
    const runs = page.getByRole("list", { name: "Last runs" });
    await expect(runs.getByRole("button")).toHaveCount(2);
    await runs.getByRole("button").first().click();
    await expect(given).toHaveValue("");
    await expect(form).toContainText("Left empty: it held a secret");

    const settings = page.getByRole("navigation", { name: "Settings" });
    await sendKeys(app, shortcut("settings"));
    await settings
      .getByRole("group", { name: "Personal", exact: true })
      .getByRole("link", { name: "Secrets", exact: true })
      .click();
    await expect(
      page.getByRole("list", { name: /^Secrets kept on/u }),
    ).toContainText("Used by publish");
    await settings.getByRole("link", { name: "Scripts" }).click();
    const trusted = page.getByRole("listitem").filter({ hasText: "platform" });
    await expect(trusted).toContainText("1 tool");
    await trusted.getByRole("button", { name: "Revoke platform" }).click();
    await expect(trusted).toHaveCount(0);
  });
});
