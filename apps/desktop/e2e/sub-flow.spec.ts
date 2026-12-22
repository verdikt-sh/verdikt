import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";

const ARGUMENT = "add a button";

const SHIP = `description: Build, then run the final checks
steps:
  - run: ./scripts/build.sh
    id: build
  - flow: /final
`;

const FINAL = `description: Lint, then test
steps:
  - run: ./scripts/lint.sh
    id: lint
  - run: ./scripts/test.sh
    id: test
`;

const BROKEN = `description: Call a flow nobody wrote
steps:
  - flow: /missing
`;

const SCRIPTS = [
  ["build.sh", "#!/bin/sh\necho built\n"],
  ["lint.sh", "#!/bin/sh\necho linted\n"],
  ["test.sh", '#!/bin/sh\necho "tested $VERDIKT_INPUT_ARGUMENTS"\n'],
] as const;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writePersonalFlows(home: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "ship.yaml"), SHIP);
  writeFileSync(join(verdikt, "flows", "final.yaml"), FINAL);
  writeFileSync(join(verdikt, "flows", "broken.yaml"), BROKEN);
  for (const [name, body] of SCRIPTS) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function openFlows(page: Page): Promise<void> {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
}

test("a flow: step runs its sub-flow to the end, the sidebar unfolds it into its steps and opens one, and a flow calling a missing flow is listed with its problem and no New task", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalFlows(await homeOf(app));
    await prompt(page).fill(`/ship ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/\d+$/u);
    const [, taskId = ""] = /\/tasks\/([\w-]+)\//u.exec(page.url()) ?? [];
    const taskView = new RegExp(`/tasks/${taskId}$`, "u");
    await expect(async () => {
      if (!taskView.test(page.url())) {
        await tasksTree(page)
          .getByRole("treeitem", { level: 1 })
          .getByRole("link")
          .click();
      }
      await expect(
        page
          .getByRole("region", { name: "Flow run", exact: true })
          .getByRole("button", { name: /\/ship/u }),
      ).toContainText("Done", { timeout: 2000 });
      await expect(page).toHaveURL(taskView, { timeout: 500 });
    }).toPass();

    const run = tasksTree(page).getByRole("treeitem", {
      level: 2,
      name: /Flow \/ship/u,
    });
    await expect(run).toHaveAttribute("aria-expanded", "false");
    await run.locator("[data-chevron]").click();
    const final = tasksTree(page).getByRole("treeitem", {
      level: 3,
      name: "final · /final",
    });
    await expect(final).toHaveAttribute("aria-expanded", "false");
    await final.locator("[data-chevron]").click();
    await expect(final).toHaveAttribute("aria-expanded", "true");
    const steps = tasksTree(page).getByRole("treeitem", { level: 4 });
    await expect(steps).toHaveCount(2);
    await final.click();
    await expect(stepArea(page)).toContainText(`tested ${ARGUMENT}`);
    await expect(page.getByText("Page not found")).toHaveCount(0);
    await tasksTree(page)
      .getByRole("treeitem", { level: 4, name: "test" })
      .click();
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/1$/u);
    await expect(stepArea(page)).toContainText(`tested ${ARGUMENT}`);

    await openFlows(page);
    const personal = page.getByRole("region", { name: /^Personal/u });
    const broken = personal
      .getByRole("listitem")
      .filter({ has: page.getByRole("link", { name: /^\/broken/u }) });
    await expect(broken).toContainText(
      "step 1 runs /missing, a flow this repo does not have.",
    );
    await expect(broken.getByRole("link", { name: "New task" })).toHaveCount(0);
  });
});
