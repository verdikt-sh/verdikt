import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";

const PUSHED = `description: Make a change, test it, then push it
version: 2
steps:
  - run: ./scripts/ok.sh
    id: plan
  - run: ./scripts/ok.sh
    id: build
  - run: ./scripts/ok.sh
    id: check
  - run: ./scripts/ok.sh
    id: push
    confirm: true
  - run: ./scripts/ok.sh
    id: announce
`;

const OK = `#!/bin/sh
echo "went well"
`;

const SIZES = [
  { width: 1100, height: 600 },
  { width: 980, height: 800 },
  { width: 1280, height: 800 },
  { width: 1680, height: 1000 },
];

const CHANGE = "keep the count right after each change. ".repeat(24);

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writePersonalPushedFlow(home: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "pushed.yaml"), PUSHED);
  writeFileSync(join(verdikt, "scripts", "ok.sh"), OK, { mode: 0o755 });
}

function approval(page: Page): Locator {
  return page.getByRole("group", { name: "Approve the step" });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step", exact: true });
}

function node(page: Page, step: string): Locator {
  return page
    .getByRole("group", { name: "Flow graph" })
    .locator(`[data-step="${step}"]`);
}

async function covers(card: Locator, under: Locator): Promise<boolean> {
  const [over, box] = await Promise.all([
    card.boundingBox(),
    under.boundingBox(),
  ]);
  if (over === null || box === null) return true;
  return (
    over.x < box.x + box.width &&
    box.x < over.x + over.width &&
    over.y < box.y + box.height &&
    box.y < over.y + over.height
  );
}

test("a step that waits for you shows its card over the graph of its run at every size, whatever the length of what it runs, with the sidebar, the task panel and the logs of the earlier steps in reach", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalPushedFlow(await homeOf(app));
    await prompt(page).fill(`/pushed ${CHANGE}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(approval(page)).toContainText("./scripts/ok.sh");
    await expect(node(page, "push")).toHaveAttribute("aria-current", "step");
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await expect
        .poll(() => covers(approval(page), node(page, "push")))
        .toBe(false);
      await expect(node(page, "push")).toBeInViewport({ ratio: 0.99 });
      await expect(
        approval(page).getByRole("button", { name: "Approve" }),
      ).toBeInViewport({ ratio: 0.99 });
    }
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await page
      .getByPlaceholder("Search files by name")
      .fill("file", { timeout: 5000 });
    await node(page, "check").click();
    await expect(approval(page)).toBeHidden();
    await expect(stepArea(page)).toContainText("went well");

    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 3, name: /^push/u })
      .getByRole("link")
      .click();
    await approval(page).getByRole("button", { name: "Approve" }).click();
    await expect(approval(page)).toBeHidden();
    await expect(stepArea(page)).toContainText("went well");
  });
});
