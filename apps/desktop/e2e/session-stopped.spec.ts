import { rmSync, writeFileSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeClaude, fakeClaudeState } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { sessionOffBar, sessionRow } from "./session-screen.js";
import { showTaskView, taskRow } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Fix the login";
const OFF = /This (?:task|session) is off\./u;
const SESSION_URL = /\/tasks\/[0-9a-f-]{36}\/sessions\/[0-9a-f-]{36}$/u;
const ANSWER = "the answer of the fake claude";
const CONVERSATION = `fake claude fullscreen${ANSWER}`;
const TEXT_IN_THE_PAGE = ["--disable-gpu", "--disable-software-rasterizer"];
const LONGER_THAN_AN_EXIT_MS = 2000;

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];
const homes: string[] = [];

test.afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
  for (const made of scratch.splice(0)) made.remove();
  hardKill(leftovers.splice(0));
});

function fullScreenClaude(): Record<string, string> {
  return { ...fakeClaude(), FAKE_AGENT_MODE: "fullscreen" };
}

async function startSession(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, TITLE);
  await expectTerminalText(page, ANSWER);
  leftovers.push(...claudes());
  return page;
}

function claudes(): number[] {
  return reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
}

function writtenRows(page: Page): Locator {
  return page.getByRole("region", { name: "Session" }).locator(".xterm-rows");
}

async function turnOffWithoutLeaving(page: Page): Promise<void> {
  await taskRow(page, TITLE).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Turn off" }).click();
}

async function expectConversationAlone(page: Page): Promise<void> {
  await expect(sessionOffBar(page, OFF)).toBeVisible();
  await expect(writtenRows(page)).toHaveText(CONVERSATION);
  await expect.poll(() => alive(claudes())).toEqual([]);
  await page.waitForTimeout(LONGER_THAN_AN_EXIT_MS);
  await expect(writtenRows(page)).toHaveText(CONVERSATION);
}

test("a session turned off while it is on screen keeps its conversation, without what claude writes as it ends", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await startSession(app);
      await expect(page).toHaveURL(SESSION_URL);

      await turnOffWithoutLeaving(page);

      await expectConversationAlone(page);
    },
    { env: fullScreenClaude(), args: TEXT_IN_THE_PAGE },
  );
});

test("a session the user comes back on while its claude still ends shows its conversation, then and once it ended", async () => {
  const ended = test.info().outputPath("claude-may-end");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await startSession(app);
      await showTaskView(page, TITLE);

      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      await page.goBack();

      await expect(sessionOffBar(page, OFF)).toBeVisible();
      await expect(writtenRows(page)).toHaveText(CONVERSATION);
      expect(alive(claudes())).toEqual(claudes());
      writeFileSync(ended, "");
      await expectConversationAlone(page);
    },
    {
      env: { ...fullScreenClaude(), FAKE_AGENT_ENDS_ONCE: ended },
      args: TEXT_IN_THE_PAGE,
    },
  );
});

test("a claude that ends by itself leaves its conversation on screen", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await startSession(app);

      await page.keyboard.type("/exit");
      await page.keyboard.press("Enter");

      await expectConversationAlone(page);
    },
    { env: fullScreenClaude(), args: TEXT_IN_THE_PAGE },
  );
});

test("a session the app closed on shows its conversation after a relaunch, without what claude writes as it ends", async () => {
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  homes.push(home.home);
  const options = {
    env: fullScreenClaude(),
    home,
    args: TEXT_IN_THE_PAGE,
  };
  await withApp(
    userData,
    async (app) => {
      await startSession(app);
    },
    options,
  );
  expect(alive(claudes())).toEqual([]);

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      if (!SESSION_URL.test(page.url())) {
        await sessionRow(page, `${TITLE}, off`).dblclick();
        await page.keyboard.press("Escape");
      }
      await expectConversationAlone(page);
    },
    options,
  );
});
