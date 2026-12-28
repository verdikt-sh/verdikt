import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { board, boardColumns, openBoard } from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { fakeCodex } from "./fake-codex.js";
import { fakeGrok, grokRuns } from "./fake-grok.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask } from "./new-task-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  APP_URL,
  openApp,
  openOrganization,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import {
  claudeStarts,
  nextClaudeStart,
  resumeButton,
} from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const FLOW = "steps:\n  - run: ./scripts/hello.sh\n    id: hello\n";
const REQUEST = "Rename the first step";
const SECOND_REQUEST = "Say goodbye at the end";
const SHOWN = "__verdiktShownNotifications";
const APP_OPENED_TWICE = 240_000;
const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TASK_TITLE = "Shard the token store";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  cleanCreatedTasks();
});

function repoWithFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "greet.yaml"), FLOW);
  return platform;
}

function mainLink(page: Page, name: string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

function conversationRows(page: Page): Locator {
  return page
    .getByRole("list", { name: "Flow conversations" })
    .getByRole("listitem");
}

function flowRow(page: Page, flow: string): Locator {
  return page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^/${flow}`, "u") });
}

function conversationIdOf(page: Page): string {
  return new URL(page.url()).searchParams.get("conversation") ?? "";
}

async function askChange(
  page: Page,
  asked: { flow: string; request: string },
): Promise<string> {
  await mainLink(page, "Flows").click();
  await flowRow(page, asked.flow).click();
  await page.getByRole("link", { name: "Edit with Claude" }).click();
  const again = page.getByRole("link", { name: "New conversation" });
  const field = page.getByRole("textbox", {
    name: `What should change in /${asked.flow}?`,
  });
  await expect(again.or(field)).toBeVisible();
  if (await again.isVisible()) {
    await again.click();
  }
  await expect(field).toBeFocused();
  await page.keyboard.type(asked.request);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect.poll(() => conversationIdOf(page)).not.toBe("");
  await expectTerminalText(page, "fake claude");
  return conversationIdOf(page);
}

async function catchSystemNotifications(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ BrowserWindow, Notification }, key) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.isFocused = () => false;
    }
    const shown: unknown[] = [];
    Reflect.set(globalThis, key, shown);
    Notification.prototype.show = function show(this: Notification): void {
      shown.push(this);
    };
  }, SHOWN);
}

function clickFirstNotification(app: ElectronApplication): Promise<boolean> {
  return app.evaluate((_electron, key) => {
    const shown = Reflect.get(globalThis, key) as Electron.Notification[];
    shown[0]?.emit("click");
    return shown.length > 0;
  }, SHOWN);
}

test("two changes asked on one flow keep a conversation each, out of the tasks, and a notification, Undo, Archived and a relaunch each lead where they should", async () => {
  test.setTimeout(APP_OPENED_TWICE);
  const platform = repoWithFlow();
  const userData = test.info().outputPath("user-data");
  let second = "";
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await catchSystemNotifications(app);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    const first = await askChange(page, { flow: "greet", request: REQUEST });
    await comeBackToTheApp(page);
    await typeHook(page, "UserPromptSubmit", { prompt: REQUEST });
    await expect(page.getByText("Claude is changing the flow…")).toBeVisible();
    await typeHook(page, "Stop", { last_assistant_message: "Renamed." });
    await expect(page.getByText("Claude is changing the flow…")).toHaveCount(0);

    second = await askChange(page, { flow: "greet", request: SECOND_REQUEST });
    expect(second).not.toBe(first);
    await expect(conversationRows(page)).toHaveCount(2);
    await expect(conversationRows(page).nth(0)).toContainText(SECOND_REQUEST);
    await expect(conversationRows(page).nth(1)).toContainText(REQUEST);
    await expect(
      sidebar(page).getByRole("tree", { name: "Tasks" }).getByRole("treeitem"),
    ).toHaveCount(0);
    await expectNoAccessibilityViolations(page, { electron: true });

    await mainLink(page, "Flows").click();
    await expect.poll(() => clickFirstNotification(app)).toBe(true);
    await expect.poll(() => conversationIdOf(page)).toBe(first);
    await expectTerminalText(page, "fake claude");

    await page.getByRole("button", { name: "Archive", exact: true }).click();
    const archived = page
      .getByRole("region", { name: "Notifications" })
      .getByRole("listitem")
      .filter({ hasText: "Conversation archived" });
    const starts = claudeStarts().length;
    await archived.getByRole("button", { name: "Undo" }).click();
    await expect(conversationRows(page)).toHaveCount(2);
    await expect.poll(() => conversationIdOf(page)).toBe(first);
    await nextClaudeStart(starts);
    await expectTerminalText(page, "fake claude");
    await expect(resumeButton(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(conversationRows(page)).toHaveCount(1);
    await mainLink(page, "Archived").click();
    const row = page
      .getByRole("list", { name: "Archived" })
      .getByRole("listitem")
      .filter({ hasText: REQUEST });
    await expect(row).toContainText("/greet");
    await expectNoAccessibilityViolations(page, { electron: true });
    expect(claudeStarts()).toHaveLength(starts + 1);
    await row.getByRole("button", { name: "Restore" }).click();
    await expect.poll(() => conversationIdOf(page)).toBe(first);
    await expect(conversationRows(page)).toHaveCount(2);
    await expect(
      page.getByText("This conversation is no longer on this computer."),
    ).toHaveCount(0);
  });

  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await expect(conversationRows(page)).toHaveCount(2);
    expect(page.url()).not.toContain("/flows/");

    await mainLink(page, "Flows").click();
    await flowRow(page, "greet").click();
    await page.getByRole("link", { name: "Edit with Claude" }).click();
    await expect.poll(() => conversationIdOf(page)).toBe(second);
    await expectTerminalText(page, "fake claude");
    await expect(resumeButton(page)).toHaveCount(0);

    await conversationRows(page).nth(1).getByRole("link").click();
    await expect.poll(() => conversationIdOf(page)).not.toBe(second);
    await expectTerminalText(page, "fake claude");
    await expect(resumeButton(page)).toHaveCount(0);
  });
});

test("a personal flow is changed with no repository connected, then deleted while its conversation stays", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const flows = join(await homeOf(app), ".verdikt", "flows");
    mkdirSync(flows, { recursive: true });
    writeFileSync(join(flows, "tidy.yaml"), FLOW);

    const conversation = await askChange(page, {
      flow: "tidy",
      request: REQUEST,
    });

    await mainLink(page, "Flows").click();
    await flowRow(page, "tidy").click();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete this flow…" }).click();
    await expect(
      page.getByRole("dialog", { name: "Delete /tidy?" }),
    ).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(`${APP_URL}flows`);

    await conversationRows(page).getByRole("link").click();
    await expect.poll(() => conversationIdOf(page)).toBe(conversation);
    await expect(page.getByText("This flow is no longer there.")).toBeVisible();
    await expectTerminalText(page, "fake claude");
  });
});

test("a flow is changed by the agent picked beside the button, among those that can", async () => {
  const claude = fakeClaude();
  const path = [fakeCodex(), fakeGrok(), claude.PATH ?? ""].join(":");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const flows = join(await homeOf(app), ".verdikt", "flows");
      mkdirSync(flows, { recursive: true });
      writeFileSync(join(flows, "tidy.yaml"), FLOW);
      await mainLink(page, "Flows").click();
      await flowRow(page, "tidy").click();

      await page.getByRole("link", { name: "Edit with Claude" }).click();
      const field = page.getByRole("textbox", {
        name: "What should change in /tidy?",
      });
      await expect(field).toBeFocused();
      await page.keyboard.type(REQUEST);
      await page.getByRole("button", { name: /^Agent: Claude/u }).click();
      await expect(
        page.getByRole("menuitemradio", { name: /^Codex/u }),
      ).toHaveCount(0);
      await page.getByRole("menuitemradio", { name: /^Grok/u }).click();
      await expect(field).toHaveValue(REQUEST);
      await expectNoAccessibilityViolations(page, { electron: true });
      await page.getByRole("button", { name: /^Ask Grok/u }).click();

      await expect.poll(() => grokRuns().length).toBe(1);
      await expect.poll(() => conversationIdOf(page)).not.toBe("");
      expect(claudeStarts()).toHaveLength(0);
    },
    { env: { ...claude, PATH: path } },
  );
});

test.describe("with a server", () => {
  useRealPostgres();

  async function connectAs(
    app: ElectronApplication,
    page: Page,
    connection: {
      server: RealServer;
      account: { email: string; password: string };
    },
  ): Promise<void> {
    await openOrganization(app, page);
    await connectTo(page, connection.server, connection.account);
    await leaveSettings(page);
    await expect(syncStatus(page)).toHaveText("Synced");
  }

  test("a flow conversation never reaches the server nor a colleague's board, while a task of the same repository does", async () => {
    test.setTimeout(APP_OPENED_TWICE);
    await withRealServer(async (server) => {
      const ownerToken = await server.createOwner(OWNER);
      await server.accept(await server.createInvitation(ownerToken), MEMBER);
      const platform = repoWithFlow();

      await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
        const samPage = await openApp(sam, "light");
        await connectAs(sam, samPage, { server, account: MEMBER });
        await openNewTask(sam, samPage);
        await addGitRepository(sam, samPage, platform.root);
        const conversation = await askChange(samPage, {
          flow: "greet",
          request: REQUEST,
        });
        const task = await createTask(sam, samPage, TASK_TITLE, {
          repo: platform.root,
        });
        await expect
          .poll(async () =>
            rowsOf(await server.dump(), "document").some(
              (row) => row.task_id === task.taskId,
            ),
          )
          .toBe(true);
        await expect(syncStatus(samPage)).toHaveText("Synced");

        const stored = JSON.stringify(await server.dump());
        expect(stored).toContain(task.taskId);
        expect(stored).not.toContain(conversation);
        expect(stored).not.toContain(REQUEST);

        await openBoard(samPage);
        await expect(board(samPage)).toContainText(TASK_TITLE);
        await expect(board(samPage)).not.toContainText(REQUEST);

        await withApp(test.info().outputPath("me", "user-data"), async (me) => {
          const page = await openApp(me, "light");
          await connectAs(me, page, { server, account: OWNER });
          await openBoard(page);
          await expect(boardColumns(page).nth(1).getByRole("link")).toHaveCount(
            1,
          );
          await expect(boardColumns(page).nth(1)).toContainText(TASK_TITLE);
          await expect(board(page)).not.toContainText(REQUEST);
        });
      });
    });
  });
});
