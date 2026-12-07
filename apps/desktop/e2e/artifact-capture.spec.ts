import { expect, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  agentToolWrites,
  backToClaude,
  foundFiles,
  reader,
  searchFiles,
  tab,
  taskPanel,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };

const OUTSIDE = "docs/rate-limits.md";

test.afterEach(() => {
  cleanCreatedTasks();
});

function artifactsTitle(page: Page) {
  return taskPanel(page)
    .getByRole("presentation")
    .filter({ hasText: /^Artifacts/u });
}

test("a .md a session writes outside the task folder is not a document of the task: it is neither listed nor offered, and opens from the file search with no way to add it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const created = await createTask(app, page, "Rate limit");
      await backToClaude(page, created);
      await expect(artifactsTitle(page)).toHaveText("Artifacts1");

      await agentToolWrites(page, OUTSIDE);

      await searchFiles(taskPanel(page)).fill("rate-limits");
      await foundFiles(taskPanel(page))
        .getByRole("option")
        .filter({ hasText: "rate-limits.md" })
        .click();
      await expect(reader(page, "rate-limits.md")).toBeVisible();
      await expect(
        taskPanel(page).getByRole("button", { name: "Add to artifacts" }),
      ).toHaveCount(0);
      await expect(
        taskPanel(page).getByText("Written outside the task folder"),
      ).toHaveCount(0);

      await tab(page, "rate-limits.md").focus();
      await page.keyboard.press("Delete");
      await expect(tab(page, "rate-limits.md")).toBeHidden();
      await searchFiles(taskPanel(page)).fill("");
      await expect(artifactsTitle(page)).toHaveText("Artifacts1");
    },
    { env: fakeClaude() },
  );
});
