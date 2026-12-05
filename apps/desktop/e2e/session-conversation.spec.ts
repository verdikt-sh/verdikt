import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  conversationFilesOf,
  type ConversationFiles,
} from "./conversation-files.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { tokenColor } from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  retryButton,
  sessionFailedBar,
  sessionRow,
  worktreeOf,
} from "./session-screen.js";
import {
  comeBackToTheApp,
  showTaskView,
  taskRow,
  typeHook,
} from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const PROMPT = "Fix the login";
const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const RECENT_MS = 60_000;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function sessionWithACopy(
  app: ElectronApplication,
  page: Page,
): Promise<{ conversation: string; files: ConversationFiles }> {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  const { sessionId } = await submitSession(page, PROMPT);
  await expectTerminalText(page, "fake claude");
  await comeBackToTheApp(page);
  const conversation = argumentAfter(
    (await nextClaudeStart(0)).args,
    "--session-id",
  );
  const files = conversationFilesOf({
    home: await homeOf(app),
    worktree: await worktreeOf(app, SLUG),
    userData: test.info().outputPath("user-data"),
    sessionId,
    conversationId: conversation,
  });
  expect(existsSync(files.file)).toBe(true);

  await typeHook(page, "Stop");
  await expect.poll(() => existsSync(files.manifest)).toBe(true);
  await page.keyboard.type("fail-later 0");
  await page.keyboard.press("Enter");
  await expect(sessionFailedBar(page)).toBeVisible();
  return { conversation, files };
}

function conversationNotFound(page: Page): Locator {
  return page.getByRole("alert", { name: "Conversation not found" });
}

function clear(files: ConversationFiles): void {
  rmSync(files.file, { force: true });
  rmSync(files.folder, { recursive: true, force: true });
}

test("a conversation Claude Code cleared is put back before Retry resumes it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { conversation, files } = await sessionWithACopy(app, page);
      clear(files);
      expect(existsSync(files.file)).toBe(false);

      await retryButton(page).click();

      const second = await nextClaudeStart(1);
      expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
      await expect(sessionFailedBar(page)).toHaveCount(0);
      await expect(terminalScreen(page)).not.toContainText(
        "No conversation found",
      );
      expect(existsSync(files.file)).toBe(true);
      expect(existsSync(files.toolResult)).toBe(true);
      expect(Date.now() - statSync(files.file).mtimeMs).toBeLessThan(RECENT_MS);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a conversation gone with no copy to put back says Conversation not found, starts no claude, and offers a New session", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { files } = await sessionWithACopy(app, page);
      clear(files);
      rmSync(files.copies, { recursive: true, force: true });

      await retryButton(page).click();

      const notice = page.getByRole("alert", {
        name: "Conversation not found",
      });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(
        `“${TITLE}” cannot resume: Claude Code no longer has this conversation, and Verdikt has no copy of it to put back.`,
      );
      await expect(notice.locator('[data-slot="empty-icon"]')).toHaveCSS(
        "background-color",
        await tokenColor(
          page,
          "color-mix(in oklab, var(--muted) 50%, transparent)",
        ),
      );
      expect(claudeStarts()).toHaveLength(1);
      await expect(sessionRow(page, TITLE)).toHaveAccessibleName(
        `${TITLE}, off`,
      );
      await notice.getByRole("link", { name: "New session" }).click();
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/new-session$/u);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("Retry on Conversation not found keeps the notice while the conversation is gone, and resumes it once its file is back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { conversation, files } = await sessionWithACopy(app, page);
      const written = readFileSync(files.file);
      clear(files);
      rmSync(files.copies, { recursive: true, force: true });
      await retryButton(page).click();
      const notice = conversationNotFound(page);
      await expect(notice).toBeVisible();

      await notice.getByRole("button", { name: "Retry" }).click();

      await expect(
        notice.getByRole("button", { name: "Retry" }),
      ).not.toHaveAttribute("aria-disabled");
      await expect(notice).toBeVisible();
      expect(claudeStarts()).toHaveLength(1);

      mkdirSync(dirname(files.file), { recursive: true });
      writeFileSync(files.file, written);
      await notice.getByRole("button", { name: "Retry" }).click();

      const second = await nextClaudeStart(1);
      expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
      await expect(notice).toHaveCount(0);
      await expect(sessionRow(page, TITLE)).toHaveAccessibleName(TITLE);
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a click on a session whose conversation is gone leaves its task off, says Conversation not found and starts no claude", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { files } = await sessionWithACopy(app, page);
      await showTaskView(page, TITLE);
      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      const off = taskRow(page, `${TITLE}, off`);
      await expect(off.getByText("off", { exact: true })).toBeVisible();
      clear(files);
      rmSync(files.copies, { recursive: true, force: true });

      await sessionRow(page, `${TITLE}, off`).click();

      await expect(conversationNotFound(page)).toBeVisible();
      await expect(off.getByText("off", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Turn on", exact: true }),
      ).toHaveCount(0);
      expect(claudeStarts()).toHaveLength(1);
    },
    KEEPS_A_CONVERSATION,
  );
});
