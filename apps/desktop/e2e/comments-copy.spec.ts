import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  commentOnDocument,
  openCommentsMenu,
  openDocument,
} from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  backToClaude,
  commentThread,
  writeTaskDocument,
} from "./reader-screen.js";
import { taskRow } from "./session-status-screen.js";

const WINDOW = { width: 1440, height: 900 };
const TITLE = "Copy the comments";
const FIRST_QUOTE = "throttle every token";
const SECOND_QUOTE = "second paragraph keeps";
const CHANGED = "(this passage has changed since the comment)";
const PLAN = [
  "# The plan",
  "",
  "We throttle every token by key.",
  "",
  "The second paragraph keeps going.",
  "",
].join("\n");

test.afterEach(() => {
  cleanCreatedTasks();
});

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function copied(
  app: ElectronApplication,
  page: Page,
  copy: () => Promise<void>,
): Promise<string> {
  await app.evaluate(({ clipboard }) => {
    clipboard.clear();
  });
  await copy();
  let text = "";
  await expect
    .poll(async () => {
      text = await app.evaluate(({ clipboard }) => clipboard.readText());
      return text;
    })
    .not.toBe("");
  await expect(toast(page, "Copied for your agent").last()).toBeVisible();
  await expect(toast(page, "Couldn't copy")).toHaveCount(0);
  return text;
}

test("Copy for agent puts one thread on the clipboard, and Copy all for agent every open thread, outdated included, with no dialog", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const created = await createTask(app, page, TITLE);
      const { taskId, taskFolder } = created;
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await commentOnDocument(page, {
        taskId,
        name: "plan.md",
        quotes: [FIRST_QUOTE, SECOND_QUOTE],
      });
      await page.reload();
      await expect(taskRow(page, TITLE)).toBeVisible();
      await backToClaude(page, created);
      const shown = await openDocument(page, "plan.md");

      await shown
        .locator("[data-block]")
        .filter({ hasText: SECOND_QUOTE })
        .getByRole("button", { name: "1 comment on this passage" })
        .click();
      const one = await copied(app, page, () =>
        commentThread(page, SECOND_QUOTE)
          .getByRole("button", { name: "Copy for agent" })
          .click(),
      );
      expect(one).toMatch(/^A comment on \S*plan\.md:/u);
      expect(one).toContain(`> ${SECOND_QUOTE}`);
      expect(one).not.toContain(FIRST_QUOTE);
      await expect(page.getByRole("dialog")).toHaveCount(0);

      writeTaskDocument(
        taskFolder,
        "plan.md",
        PLAN.replace("We throttle every token by key.", "We cap each caller."),
      );
      await expect(
        shown.getByRole("region", { name: "Outdated comments" }),
      ).toBeVisible();
      const menu = await openCommentsMenu(page);
      const all = await copied(app, page, () =>
        menu.getByRole("button", { name: "Copy all for agent" }).click(),
      );
      expect(all).toMatch(/^2 comments on \S*plan\.md:/u);
      expect(all).toContain(`> ${FIRST_QUOTE}\n${CHANGED}`);
      expect(all).toContain(`> ${SECOND_QUOTE}`);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});
