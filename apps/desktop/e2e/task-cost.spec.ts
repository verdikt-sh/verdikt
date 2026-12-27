import { appendFileSync } from "node:fs";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import {
  conversationFilesOf,
  replyLine,
  TOKENS_PER_USD,
} from "./conversation-files.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch } from "./script-tasks.js";
import {
  argumentAfter,
  nextClaudeStart,
  worktreeOf,
} from "./session-screen.js";
import {
  comeBackToTheApp,
  showTaskView,
  typeHook,
} from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Fix the login";
const LATER_MS = 4000;

function details(page: Page): Locator {
  return page.getByRole("region", { name: "Details" });
}

function sessions(page: Page): Locator {
  return page.getByRole("region", { name: "Sessions" });
}

test("a reply changes the cost of its task and of its session, on the page already open", async () => {
  const repo = repoWithoutLaunch();
  try {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, repo.root);
        const { sessionId } = await submitSession(page, TITLE);
        await expectTerminalText(page, "fake claude");
        await comeBackToTheApp(page);
        const { file } = conversationFilesOf({
          home: await homeOf(app),
          worktree: await worktreeOf(app, "fix-the-login"),
          userData: test.info().outputPath("user-data"),
          sessionId,
          conversationId: argumentAfter(
            (await nextClaudeStart(0)).args,
            "--session-id",
          ),
        });
        appendFileSync(file, replyLine("one", 2 * TOKENS_PER_USD));
        await typeHook(page, "Stop");
        await page.keyboard.type(`hook-later ${String(LATER_MS)} Stop`);
        await page.keyboard.press("Enter");

        await showTaskView(page, TITLE);
        await expect(details(page)).toContainText("Cost$2.00");
        await expect(sessions(page)).toContainText("Cost $2.00");

        appendFileSync(file, replyLine("two", 3 * TOKENS_PER_USD));
        await expect(details(page)).toContainText("Cost$5.00");
        await expect(sessions(page)).toContainText("Cost $5.00");

        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await expectNoAccessibilityViolations(page, { electron: true });
        }
      },
      { env: { FAKE_AGENT_CONVERSATION: "keep" } },
    );
  } finally {
    repo.remove();
  }
});
