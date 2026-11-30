import { expect, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { agentToolWrites, backToClaude, taskPanel } from "./reader-screen.js";
import {
  startRecordingRenders,
  stopRecordingRenders,
  windowRecordingRenders,
} from "./render-budget.js";
import { terminalScreen } from "./terminal-screen.js";

const WINDOW = { width: 1440, height: 900 };

const OFFERS = "Written outside the task folder";

test.afterEach(cleanCreatedTasks);

function offers(page: Page) {
  return taskPanel(page).getByRole("list", { name: OFFERS });
}

function worktreeFooter(page: Page) {
  return taskPanel(page).getByText(/^Type to search the /u);
}

function offersTitle(page: Page) {
  return taskPanel(page)
    .getByRole("presentation")
    .filter({ hasText: new RegExp(`^${OFFERS}`, "u") });
}

async function warmTooltips(page: Page): Promise<void> {
  const dismiss = offers(page).getByRole("button", { name: "Dismiss" });
  await dismiss.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Dismiss");
  await page.mouse.move(WINDOW.width / 2, WINDOW.height - 20, { steps: 20 });
  await expect(
    page.locator('[data-slot="tooltip-content"]:not([data-state="closed"])'),
  ).toHaveCount(0);
}

test("an offer that arrives renders nothing outside the group of offers and the worktree's file count", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await windowRecordingRenders(app);
      await page.setViewportSize(WINDOW);
      const created = await createTask(app, page, "Rate limit");
      await backToClaude(page, created);
      await agentToolWrites(page, "docs/first.md");
      await expect(offers(page).getByRole("listitem")).toHaveCount(1);

      await warmTooltips(page);
      await expect(worktreeFooter(page)).toContainText("the 2 files");
      await startRecordingRenders(page);
      await page.keyboard.type("tool-write docs/second.md");
      await page.keyboard.press("Enter");
      await expect(terminalScreen(page)).toContainText(
        "written:docs/second.md",
      );
      await expect(offers(page).getByRole("listitem")).toHaveCount(2);
      await expect(offersTitle(page)).toHaveText(`${OFFERS}2`);
      await expect(worktreeFooter(page)).toContainText("the 3 files");
      const renders = await stopRecordingRenders(page, [
        offers(page),
        offersTitle(page),
        worktreeFooter(page),
      ]);

      expect(renders.count).toBeGreaterThan(0);
      expect(renders.outside).toEqual([]);
    },
    { env: fakeClaude() },
  );
});
