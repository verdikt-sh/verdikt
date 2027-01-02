import { existsSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { alive, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState } from "./fake-claude.js";
import { MACOS_TAG, withApp } from "./launch-app.js";
import {
  addGitRepository,
  heading,
  openNewTask,
  pressNewTask,
  submitSession,
} from "./new-task-screen.js";
import {
  repoAskingInItsTask,
  repoWithLaunch,
  type ScriptRepo,
  trustDialog,
} from "./script-tasks.js";
import { claudeStarts, nextClaudeStart, sessionRow } from "./session-screen.js";
import {
  askToCloseTheWindow,
  askToQuit,
  taskRow,
} from "./session-status-screen.js";
import {
  expectTerminalText,
  focusTerminal,
  terminalScreen,
} from "./terminal-screen.js";

const FIRST = "Fix the login";
const SECOND = "Dark mode";
const ADDED = "Add a test for the expiry";
const SETTLED_MS = 1500;

const QUIT_AFTER_MS = [0, 30, 100, 300];

const scratch: ScriptRepo[] = [];

test.describe.configure({ timeout: 90_000 });

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function heldLaunch(): {
  script: string;
  letGo: () => void;
  hold: () => void;
} {
  const gate = test.info().outputPath("launch-may-end");
  return {
    script: `#!/bin/sh\nwhile [ ! -f '${gate}' ]; do sleep 0.1; done\n`,
    letGo: () => {
      writeFileSync(gate, "");
    },
    hold: () => {
      rmSync(gate);
    },
  };
}

async function leave(app: ElectronApplication, page: Page): Promise<void> {
  await pressNewTask(app);
  await expect(heading(page)).toBeVisible();
}

async function launchThenLeave(
  app: ElectronApplication,
  script: string,
): Promise<Page> {
  const platform = repoWithLaunch(script);
  scratch.push(platform);
  const page = await app.firstWindow();
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, FIRST, { trusting: true });
  await leave(app, page);
  return page;
}

function claudePids(): number[] {
  return reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
}

function promptsStarted(): Set<string | undefined> {
  return new Set(claudeStarts().map(({ args }) => args.at(-1)));
}

test("tasks launched one after the other start their agent though their pages were left, and each page then shows it at its own size", async () => {
  const { script, letGo } = heldLaunch();
  const platform = repoWithLaunch(script);
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, FIRST, { trusting: true });
    await openNewTask(app, page);
    await submitSession(page, SECOND);
    await leave(app, page);
    expect(claudeStarts()).toEqual([]);

    letGo();

    await expect.poll(promptsStarted).toEqual(new Set([FIRST, SECOND]));
    await expect(heading(page)).toBeVisible();

    for (const title of [FIRST, SECOND]) {
      await sessionRow(page, title).click();
      await expectTerminalText(page, "fake claude");
      await focusTerminal(page);
      await expect(async () => {
        await page.keyboard.type("size");
        await page.keyboard.press("Enter");
        await expect(terminalScreen(page)).toContainText(
          /size:(?!80x24)\d+x\d+/u,
          { timeout: 1000 },
        );
      }).toPass();
    }
    expect(claudeStarts()).toHaveLength(2);
  });
});

test("a session added to a task that was off starts its agent once the launch passed, though its page was left and opened again meanwhile", async () => {
  const { script, letGo } = heldLaunch();
  const platform = repoWithLaunch(script);
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, FIRST, { trusting: true });
    await taskRow(page, FIRST).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Turn off" }).click();
    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: "New session" })
      .click();
    await submitSession(page, ADDED);
    await leave(app, page);
    await sessionRow(page, ADDED).click();
    await leave(app, page);

    letGo();

    const start = await nextClaudeStart(0);
    expect(start.args.at(-1)).toBe(ADDED);
    await sessionRow(page, ADDED).click();
    await expectTerminalText(page, "fake claude");
    expect(claudeStarts()).toHaveLength(1);
  });
});

test("a task left while its launch.sh waits for the user's trust runs neither the script nor the agent, and starts once it is trusted, its page left again", async () => {
  const ran = test.info().outputPath("launch-ran");
  const platform = repoAskingInItsTask(`#!/bin/sh\necho ran > '${ran}'\n`);
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, FIRST);
    await page.getByRole("button", { name: "Don't run" }).click();
    await leave(app, page);
    await page.waitForTimeout(SETTLED_MS);
    expect(existsSync(ran)).toBe(false);
    expect(claudeStarts()).toEqual([]);

    await sessionRow(page, FIRST).click();
    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(trustDialog(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(trustDialog(page)).toHaveCount(0);
    await leave(app, page);

    await nextClaudeStart(0);
    expect(existsSync(ran)).toBe(true);
    await expect(heading(page)).toBeVisible();
  });
});

test("a task archived while its launch.sh runs, its page left, never starts its agent", async () => {
  const { script, letGo } = heldLaunch();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await launchThenLeave(app, script);

    await taskRow(page, FIRST).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page
      .getByRole("dialog", { name: `Archive task “${FIRST}”?` })
      .getByRole("button", { name: /^Archive/u })
      .click();
    await expect(taskRow(page, FIRST)).toHaveCount(0);
    letGo();
    await page.waitForTimeout(SETTLED_MS);

    expect(claudeStarts()).toEqual([]);
  });
});

for (const afterMs of QUIT_AFTER_MS) {
  test(`quitting ${String(afterMs)} ms after the launch of a task left may end leaves no agent running`, async () => {
    const { script, letGo } = heldLaunch();
    await withApp(test.info().outputPath("user-data"), async (app) => {
      await launchThenLeave(app, script);
      const exited = new Promise((resolve) => {
        app.process().once("exit", resolve);
      });

      letGo();
      await setTimeout(afterMs);
      await askToQuit(app);
      await exited;
      await setTimeout(SETTLED_MS);

      expect(alive(claudePids())).toEqual([]);
    });
  });
}

test(
  "closing the window while the launch of a task left runs starts no agent, and a window opened again starts it once, then the agent of a task it leaves",
  { tag: MACOS_TAG },
  async () => {
    const { script, letGo, hold } = heldLaunch();
    await withApp(test.info().outputPath("user-data"), async (app) => {
      await launchThenLeave(app, script);

      await askToCloseTheWindow(app);
      await expect
        .poll(() =>
          app.evaluate(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
          ),
        )
        .toBe(0);
      letGo();
      await setTimeout(SETTLED_MS);
      expect(claudeStarts()).toEqual([]);

      const opened = app.waitForEvent("window");
      await app.evaluate(({ app: electron }) => {
        electron.emit("activate");
      });
      const page = await opened;
      await sessionRow(page, FIRST).click();
      await expectTerminalText(page, "fake claude");
      expect(claudeStarts().map(({ args }) => args.at(-1))).toEqual([FIRST]);

      hold();
      await openNewTask(app, page);
      await submitSession(page, SECOND);
      await leave(app, page);
      letGo();
      await expect.poll(promptsStarted).toEqual(new Set([FIRST, SECOND]));
    });
  },
);
