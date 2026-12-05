import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState } from "./fake-claude.js";
import { LINUX_TAG, withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  nextClaudeStart,
  sessionRow,
  sessionTerminal,
} from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const TITLE = "Fix the login";

const FOCUS_REPORTS_ON = "[?1004h";

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  hardKill(leftovers.splice(0));
});

function terminalInput(page: Page): Locator {
  return sessionTerminal(page).locator(".xterm-helper-textarea");
}

async function startSession(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, TITLE);
  await expectTerminalText(page, "fake claude");
  await expect(terminalInput(page)).toBeFocused();
}

test("the terminal takes the keyboard each time its session is shown: on a click on its row, and back from New task", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);

    await sessionRow(page, TITLE).click();
    await expect(terminalInput(page)).toBeFocused();
    await page.keyboard.type("on-the-row");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "echo:on-the-row");

    await page.getByRole("tree", { name: "Tasks" }).focus();
    await sessionRow(page, TITLE).click();
    await expect(terminalInput(page)).toBeFocused();

    await openNewTask(app, page);
    await sessionRow(page, TITLE).click();
    await expect(terminalInput(page)).toBeFocused();
    await page.keyboard.type("back-again");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "echo:back-again");
  });
});

test("Enter in the title field of the session shown gives the keyboard back to its terminal, and Escape to the tree", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    const field = page.getByRole("textbox", { name: "Session title" });

    await sessionRow(page, TITLE).dblclick();
    await expect(field).toBeFocused();
    await field.fill("Safari login");
    await page.keyboard.press("Enter");

    await expect(field).toHaveCount(0);
    await expect(terminalInput(page)).toBeFocused();
    await page.keyboard.type("renamed");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "echo:renamed");

    await sessionRow(page, "Safari login").dblclick();
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");

    await expect(field).toHaveCount(0);
    await expect(page.getByRole("tree", { name: "Tasks" })).toBeFocused();
  });
});

test("Tab and Shift+Tab typed in the terminal go to claude alone, and the focus stays in the terminal", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page);

      await page.keyboard.press("Shift+Tab");
      await expectTerminalText(page, "bytes:1b5b5a");
      await expect(terminalInput(page)).toBeFocused();

      await page.keyboard.press("Tab");
      await expectTerminalText(page, "bytes:09");
      await expect(terminalInput(page)).toBeFocused();
    },
    { env: { FAKE_AGENT_MODE: "bytes" } },
  );
});

test(
  "Shift+Enter typed in the terminal reaches claude as a new line, and Enter as a return",
  { tag: LINUX_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await startSession(app, page);

        await page.keyboard.press("Shift+Enter");
        await expectTerminalText(page, "bytes:1b0d");

        await page.keyboard.press("Enter");
        await expectTerminalText(page, "bytes:0d");
      },
      { env: { FAKE_AGENT_MODE: "bytes" } },
    );
  },
);

test("Esc and U typed in the terminal go to claude, never to the page, and the focus stays in the terminal", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page);
      const url = page.url();

      await page.keyboard.press("Escape");
      await expectTerminalText(page, "bytes:1b");
      await expect(terminalInput(page)).toBeFocused();

      await page.keyboard.press("u");
      await expectTerminalText(page, "bytes:75");
      await expect(terminalInput(page)).toBeFocused();
      await expect(
        sessionRow(page, TITLE).getByRole("img", { name: "Unread" }),
      ).toHaveCount(0);
      expect(page.url()).toBe(url);
    },
    { env: { FAKE_AGENT_MODE: "bytes" } },
  );
});

test("the wheel still reaches claude as SGR mouse reports once its session has been left and shown again", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page);
      const screen = sessionTerminal(page).locator(".xterm-screen");

      await screen.hover();
      await page.mouse.wheel(0, -200);
      await expectTerminalText(page, "mouse:ESC[<64;");

      await openNewTask(app, page);
      await sessionRow(page, TITLE).click();
      await expect(terminalInput(page)).toBeFocused();
      await screen.hover();
      await page.mouse.wheel(0, 200);
      await expectTerminalText(page, "mouse:ESC[<65;");
    },
    { env: { FAKE_AGENT_MODE: "mouse" } },
  );
});

test("a session resumed in the terminal it kept gets no focus report its first claude had asked for", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await page.keyboard.type("plain ");
    await page.keyboard.press("Escape");
    await page.keyboard.type(FOCUS_REPORTS_ON);
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "^[[I");
    await page.keyboard.press("Enter");
    const running = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    leftovers.push(...running);
    await showTaskView(page, TITLE);
    await page.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect.poll(() => alive(running)).toEqual([]);

    await sessionRow(page, new RegExp(`^${TITLE}`, "u")).click();
    await nextClaudeStart(1);
    await expect(terminalInput(page)).toBeFocused();
    await page.keyboard.type("after");
    await page.keyboard.press("Enter");

    await expectTerminalText(page, "echo:after");
    await expect(terminalScreen(page)).not.toContainText("^[[I");
  });
});
