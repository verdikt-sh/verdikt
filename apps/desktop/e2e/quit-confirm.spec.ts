import type { ChildProcess } from "node:child_process";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";
import { QUIT_REQUEST_MESSAGE } from "@repo/sdk/electron-bridge";

import { fakeClaudeState } from "./fake-claude.js";
import { MACOS_TAG, withApp } from "./launch-app.js";
import type { ScriptRepo } from "./script-tasks.js";
import { openOrganization } from "./server-screen.js";
import { sessionRow, sessionTerminal } from "./session-screen.js";
import {
  askToCloseTheWindow,
  askToQuit,
  closeDialog,
  glyphOf,
  quitDialog,
  startHookedSession,
  typeHook,
} from "./session-status-screen.js";

const TITLE = "Fix the login";
const QUIT_PROMPTLY_MS = 10_000;

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  hardKill(leftovers.splice(0));
  for (const made of scratch.splice(0)) made.remove();
});

function closed(app: ElectronApplication): Promise<void> {
  return new Promise((resolve) => {
    app.process().once("exit", () => {
      resolve();
    });
  });
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function claudePids(): number[] {
  const pids = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
  leftovers.push(...pids);
  return pids;
}

function terminalInput(page: Page): Locator {
  return sessionTerminal(page).locator(".xterm-helper-textarea");
}

function windowCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
  );
}

const AFTER_THE_LAST_WINDOW =
  process.platform === "darwin" ? "running" : "quit";

async function afterClosing(
  app: ElectronApplication,
  main: ChildProcess,
): Promise<"open" | "running" | "quit"> {
  if (hasExited(main)) {
    return "quit";
  }
  return (await windowCount(app).catch(() => 0)) === 0 ? "running" : "open";
}

async function recordQuestions(page: Page): Promise<string[]> {
  const asked: string[] = [];
  const marker = `${QUIT_REQUEST_MESSAGE}:`;
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith(marker)) asked.push(text.slice(marker.length));
  });
  await page.evaluate((type) => {
    window.addEventListener("message", (event: MessageEvent) => {
      const data = event.data as { type?: string; subject?: string } | null;
      if (data?.type === type) {
        console.info(`${type}:${String(data.subject)}`);
      }
    });
  }, QUIT_REQUEST_MESSAGE);
  return asked;
}

test("quitting while a session works asks first: Keep working keeps the app and its agent, Quit stops both", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Working",
    );
    const claude = claudePids();
    expect(alive(claude)).toEqual(claude);
    const asked = await recordQuestions(page);
    await expect(terminalInput(page)).toBeFocused();

    await askToQuit(app);

    const dialog = quitDialog(page);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Quit while 1 agent is working?" }),
    ).toBeVisible();
    await expect(
      dialog
        .getByRole("list", { name: "Working sessions" })
        .getByRole("listitem"),
    ).toHaveText([`${TITLE}${TITLE}`]);
    await expect(
      dialog.getByRole("button", { name: "Keep working" }),
    ).toBeFocused();

    await dialog.getByRole("button", { name: "Keep working" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(terminalInput(page)).toBeFocused();
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Working",
    );
    expect(alive(claude)).toEqual(claude);

    const exited = closed(app);
    await askToQuit(app);
    await expect(dialog).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");

    await exited;
    await expect.poll(() => alive(claude)).toEqual([]);
    expect(asked).toEqual(["app", "app"]);
  });
});

test("quitting from Settings while a session works asks first, and Keep working keeps the app and its agent", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Working",
    );
    const claude = claudePids();
    await openOrganization(app, page);

    await askToQuit(app);

    const dialog = quitDialog(page);
    await expect(
      dialog.getByRole("heading", { name: "Quit while 1 agent is working?" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Keep working" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Organizations",
    );
    expect(alive(claude)).toEqual(claude);
  });
});

test(
  "closing the window while a session works asks first: Keep working keeps the window and its agent, a reload asks nothing, Close window stops the agent and keeps the app on macOS",
  { tag: MACOS_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      const main = app.process();
      scratch.push(await startHookedSession(app, page, TITLE));
      await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
      await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
        "Working",
      );
      const claude = claudePids();
      await expect(terminalInput(page)).toBeFocused();

      await askToCloseTheWindow(app);

      const dialog = closeDialog(page);
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("heading", {
          name: "Close the window while 1 agent is working?",
        }),
      ).toBeVisible();
      await expect(dialog).toContainText(
        "Closing the window stops them in the middle of their turn.",
      );
      await expect(
        dialog
          .getByRole("list", { name: "Working sessions" })
          .getByRole("listitem"),
      ).toHaveText([`${TITLE}${TITLE}`]);
      await expect(
        dialog.getByRole("button", { name: "Keep working" }),
      ).toBeFocused();

      await dialog.getByRole("button", { name: "Keep working" }).click();

      await expect(dialog).toHaveCount(0);
      await expect(terminalInput(page)).toBeFocused();
      expect(await windowCount(app)).toBe(1);
      expect(alive(claude)).toEqual(claude);

      await page.reload();
      await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
        "Working",
      );
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(alive(claude)).toEqual(claude);

      await askToCloseTheWindow(app);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: /^Close window/u }).click();

      await expect
        .poll(() => afterClosing(app, main))
        .toBe(AFTER_THE_LAST_WINDOW);
      await expect.poll(() => alive(claude)).toEqual([]);
    });
  },
);

test("closing the window with no session working asks nothing and stops the agents, and quits the app off macOS", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const main = app.process();
    scratch.push(await startHookedSession(app, page, TITLE));
    const claude = claudePids();
    let asked = false;
    void page
      .getByRole("dialog")
      .waitFor({ state: "visible", timeout: QUIT_PROMPTLY_MS })
      .then(() => {
        asked = true;
      })
      .catch(() => null);

    await askToCloseTheWindow(app);

    await expect
      .poll(() => afterClosing(app, main), { timeout: QUIT_PROMPTLY_MS })
      .toBe(AFTER_THE_LAST_WINDOW);
    expect(asked).toBe(false);
    await expect.poll(() => alive(claude)).toEqual([]);
  });
});

test("quitting with no session working asks nothing and stops the agents", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));
    const claude = claudePids();
    const main = app.process();
    let asked = false;
    void quitDialog(page)
      .waitFor({ state: "visible", timeout: QUIT_PROMPTLY_MS })
      .then(() => {
        asked = true;
      })
      .catch(() => null);

    await askToQuit(app);

    await expect
      .poll(() => hasExited(main), {
        timeout: QUIT_PROMPTLY_MS,
      })
      .toBe(true);
    expect(asked).toBe(false);
    await expect.poll(() => alive(claude)).toEqual([]);
  });
});
