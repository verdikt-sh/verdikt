import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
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
      await expect(form.getByRole("button", { name: "Run" })).toHaveCount(0);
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
