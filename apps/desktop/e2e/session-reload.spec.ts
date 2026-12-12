import { writeFileSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { alive, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState, floodWritten } from "./fake-claude.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  heading,
  openNewTask,
  pressNewTask,
  submitSession,
} from "./new-task-screen.js";
import { withPageAfterCrash } from "./renderer-crash.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { nextClaudeStart, sessionRow } from "./session-screen.js";
import { taskRow } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const TITLE = "Fix the login";
const GRACE_MS = 10_000;
const PAST_THE_GRACE_MS = GRACE_MS + 3000;
const FLOOD_BYTES = 1_048_576;

const scratch: ScriptRepo[] = [];

test.describe.configure({ timeout: 90_000 });

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function withRunningSession(
  use: (app: ElectronApplication, page: Page, agent: number) => Promise<void>,
): Promise<void> {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, TITLE);
    await nextClaudeStart(0);
    await expectTerminalText(page, "fake claude");
    await focusTerminal(page);
    await use(app, page, agentPid());
  });
}

function agentPid(): number {
  const pid = reportedArgv(fakeClaudeState()).at(-1)?.pid ?? null;
  if (pid === null) {
    throw new Error("the fake claude reported no pid");
  }
  return pid;
}

async function typeLine(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function goToSettings(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await sendKeys(app, shortcut("settings"));
  await expect(page).toHaveURL(/settings\//u);
}

async function goToNewTask(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await pressNewTask(app);
  await expect(heading(page)).toBeVisible();
}

async function showSession(page: Page): Promise<void> {
  await taskRow(page, TITLE).click();
  await sessionRow(page, TITLE).click();
}

async function stillRunsAndEchoes(page: Page, agent: number): Promise<void> {
  await focusTerminal(page);
  await typeLine(page, "after");
  await expectTerminalText(page, "echo:after");
  expect(agentPid()).toBe(agent);
}

for (const { screen, goTo } of [
  { screen: "Settings", goTo: goToSettings },
  { screen: "New task", goTo: goToNewTask },
]) {
  test(`a session goes on past the grace period after a reload on ${screen}, and answers when shown`, async () => {
    await withRunningSession(async (app, page, agent) => {
      await typeLine(page, "before");
      await expectTerminalText(page, "echo:before");
      await goTo(app, page);

      await page.reload();

      await page.waitForTimeout(PAST_THE_GRACE_MS);
      expect(alive([agent])).toEqual([agent]);
      await goToNewTask(app, page);
      await showSession(page);
      await expectTerminalText(page, "echo:before");
      await stillRunsAndEchoes(page, agent);
    });
  });
}

test("a session no screen shows after a reload is not paused while it prints", async () => {
  await withRunningSession(async (app, page, agent) => {
    const floodNow = test.info().outputPath("flood-now");
    await typeLine(page, `flood-when ${String(FLOOD_BYTES)} ${floodNow}`);
    await goToNewTask(app, page);

    await page.reload();
    await page.waitForTimeout(PAST_THE_GRACE_MS);
    writeFileSync(floodNow, "");

    await expect.poll(() => floodWritten(fakeClaudeState())).toBe(FLOOD_BYTES);
    await showSession(page);
    await stillRunsAndEchoes(page, agent);
  });
});

test("a session goes on past the grace period after the renderer crashes on another screen", async () => {
  await withRunningSession(async (app, page, agent) => {
    await goToNewTask(app, page);

    await withPageAfterCrash(app, async (reloaded) => {
      await reloaded.waitForTimeout(PAST_THE_GRACE_MS);
      expect(alive([agent])).toEqual([agent]);
      await showSession(reloaded);
      await stillRunsAndEchoes(reloaded, agent);
    });
  });
});
