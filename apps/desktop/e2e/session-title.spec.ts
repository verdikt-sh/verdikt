import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { fakeClaudeTitles, titleStarts } from "./fake-claude-models.js";
import { withApp } from "./launch-app.js";
import { openSessionView, retryButton, sessionRow } from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const FIRST_LINE =
  "Fix the login page, which crashes on Safari when the user comes back from the password reset";
const PROMPT = `${FIRST_LINE}\n\nThe logs are in the support ticket.`;
const SHORT = "Login crash on Safari";

test.afterEach(() => {
  cleanCreatedTasks();
});

function taskRow(page: Page, name: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name, exact: true });
}

async function typeLine(page: Page, text: string): Promise<void> {
  await expect(terminalScreen(page)).toContainText("fake claude");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

test("a new session shows the first line of its prompt, then the short title Haiku wrote, for the session and its task, and keeps it when it resumes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId, sessionId } = await createTask(app, page, PROMPT);
      await expect(
        sessionRow(page, new RegExp(`^${FIRST_LINE}`, "u")),
      ).toBeVisible();

      await expect(
        sessionRow(page, new RegExp(`^${SHORT}`, "u")),
      ).toBeVisible();
      await expect(taskRow(page, SHORT)).toBeVisible();

      const [call, ...others] = titleStarts();
      expect(others).toEqual([]);
      expect(call?.cwd).toBe("/");
      expect(call?.prompt).toBe(
        `<message>\n${PROMPT}\n</message>\n\nTitle of the message above, in its language, without answering it:`,
      );
      expect(call?.entrypoint).toBe("sdk-cli");
      expect(call?.args).toEqual(
        expect.arrayContaining([
          "-p",
          "--model",
          "haiku",
          "--no-session-persistence",
        ]),
      );
      expect(call?.args).not.toContain("--bare");

      await openSessionView(
        page,
        { taskId, sessionId },
        new RegExp(`^${SHORT}`, "u"),
      );
      await expectTerminalText(page, "fake claude");
      await typeLine(page, "fail-later 0");
      await expect(sessionRow(page, `${SHORT}, off`)).toBeVisible();
      await retryButton(page).click();
      await expectTerminalText(page, "fake claude");

      await expect(
        sessionRow(page, new RegExp(`^${SHORT}`, "u")),
      ).toBeVisible();
      expect(titleStarts()).toHaveLength(1);
    },
    { env: fakeClaudeTitles({ title: SHORT, titleDelayMs: 5000 }) },
  );
});

test("a task renamed before the short title comes keeps its name, and its session takes the short title", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await createTask(app, page, PROMPT);
      await showTaskView(page, FIRST_LINE);
      await page
        .getByRole("heading", { level: 1 })
        .getByRole("button", { name: FIRST_LINE })
        .click();
      const field = page.getByRole("textbox", { name: "Task title" });
      await field.fill("Safari login");
      await page.keyboard.press("Enter");
      await expect(taskRow(page, "Safari login")).toBeVisible();

      await expect(
        sessionRow(page, new RegExp(`^${SHORT}`, "u")),
      ).toBeVisible();
      await expect(taskRow(page, "Safari login")).toBeVisible();
      await expect(taskRow(page, SHORT)).toHaveCount(0);
    },
    { env: fakeClaudeTitles({ title: SHORT, titleDelayMs: 10_000 }) },
  );
});
