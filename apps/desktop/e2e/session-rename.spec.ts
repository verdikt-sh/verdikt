import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { fakeClaudeTitles } from "./fake-claude-models.js";
import { withApp } from "./launch-app.js";
import { sessionRow } from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";

const PROMPT = "Fix the login page\n\nIt crashes on Safari.";
const FIRST_LINE = "Fix the login page";
const SHORT = "Login crash on Safari";

test.afterEach(() => {
  cleanCreatedTasks();
});

function taskRow(page: Page, name: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name, exact: true });
}

function titleField(page: Page): Locator {
  return page.getByRole("textbox", { name: "Session title" });
}

async function openField(page: Page, title: string): Promise<void> {
  await sessionRow(page, title).dblclick();
  await expect(titleField(page)).toBeFocused();
}

test("a session renamed in its row keeps the new title everywhere, after a reload too, and Escape or a blank title change nothing", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await createTask(app, page, PROMPT);
    await expect(sessionRow(page, FIRST_LINE)).toBeVisible();

    await openField(page, FIRST_LINE);
    await expect(titleField(page)).toHaveValue(FIRST_LINE);
    expect(
      await titleField(page).evaluate((field: HTMLInputElement) => [
        field.selectionStart,
        field.selectionEnd,
      ]),
    ).toEqual([FIRST_LINE.length, FIRST_LINE.length]);
    await titleField(page).fill("Safari login");
    await page.keyboard.press("Enter");

    await expect(titleField(page)).toHaveCount(0);
    await expect(sessionRow(page, "Safari login")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Safari login" }),
    ).toBeVisible();
    await expect(taskRow(page, FIRST_LINE)).toBeVisible();

    await page.reload();
    await expect(sessionRow(page, "Safari login")).toBeVisible();

    await openField(page, "Safari login");
    await titleField(page).fill("Something else");
    await page.keyboard.press("Escape");
    await expect(titleField(page)).toHaveCount(0);
    await expect(sessionRow(page, "Safari login")).toBeVisible();

    await openField(page, "Safari login");
    await titleField(page).fill("   ");
    await page.keyboard.press("Enter");
    await expect(titleField(page)).toHaveCount(0);
    await expect(sessionRow(page, "Safari login")).toBeVisible();

    await showTaskView(page, FIRST_LINE);
    await expect(
      page
        .getByRole("region", { name: "Sessions" })
        .getByRole("link", { name: /Safari login/u }),
    ).toBeVisible();
  });
});

test("a session renamed before its short title comes keeps the title the user gave it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await createTask(app, page, PROMPT);
      await expect(sessionRow(page, FIRST_LINE)).toBeVisible();

      await openField(page, FIRST_LINE);
      await titleField(page).fill("Safari login");
      await titleField(page).blur();
      await expect(sessionRow(page, "Safari login")).toBeVisible();

      await expect(taskRow(page, SHORT)).toBeVisible();
      await expect(sessionRow(page, "Safari login")).toBeVisible();
      await expect(sessionRow(page, SHORT)).toHaveCount(0);
    },
    { env: fakeClaudeTitles({ title: SHORT, titleDelayMs: 5000 }) },
  );
});
