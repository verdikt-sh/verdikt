import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaude, fakeClaudeState } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import {
  repoWithLaunch,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  resumeButton,
  sessionOffBar,
  sessionRow,
  sessionTerminal,
  worktreeOf,
} from "./session-screen.js";
import { showTaskView, taskRow } from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const OTHER = "Write the tests";
const SESSION_URL = /\/tasks\/[0-9a-f-]{36}\/sessions\/[0-9a-f-]{36}$/u;
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const TASK_OFF = /This task is off\. Its worktree and branch are kept\./u;
const SLOW_LAUNCH = "#!/bin/sh\necho launched >> .verdikt/launches\nsleep 2\n";
const FAILS_THE_SECOND_TIME = [
  "#!/bin/sh",
  "echo launched >> .verdikt/launches",
  'test "$(wc -l < .verdikt/launches)" -ne 2',
  "",
].join("\n");
const LONGER_THAN_A_WAKE_MS = 1500;

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  hardKill(leftovers.splice(0));
});

function keep(made: ScriptRepo): ScriptRepo {
  scratch.push(made);
  return made;
}

function claudeSlowToEnd(): Record<string, string> {
  return claudeThrough((claude) => [
    "trap 'sleep 3; exit 0' HUP TERM",
    `${claude} "$@"`,
    "sleep 3",
  ]);
}

function claudeSlowToResume(): Record<string, string> {
  return claudeThrough((claude) => [
    'case " $* " in *" --resume "*) sleep 3 ;; esac',
    `exec ${claude} "$@"`,
  ]);
}

function claudeThrough(
  lines: (claude: string) => string[],
): Record<string, string> {
  const env = fakeClaude();
  const [fake = ""] = (env.PATH ?? "").split(":");
  const bin = test.info().outputPath("slow-claude");
  mkdirSync(bin, { recursive: true });
  const script = join(bin, "claude");
  writeFileSync(
    script,
    ["#!/bin/sh", ...lines(`'${join(fake, "claude")}'`), ""].join("\n"),
  );
  chmodSync(script, 0o755);
  return { ...env, PATH: [bin, env.PATH].join(":") };
}

async function countBlankFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { body } = document;
    body.dataset.blankFrames = "0";
    let woke = false;
    const look = (): void => {
      const shown = document.querySelector(".xterm")?.closest("section");
      woke ||= shown?.checkVisibility() === true;
      if (woke && shown?.checkVisibility() !== true) {
        body.dataset.blankFrames = String(Number(body.dataset.blankFrames) + 1);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

function blankFrames(page: Page): Promise<number> {
  return page.evaluate(() => Number(document.body.dataset.blankFrames));
}

function claudes(): number[] {
  return reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
}

async function startSession(
  app: ElectronApplication,
  page: Page,
  platform: ScriptRepo,
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, TITLE);
  return argumentAfter((await nextClaudeStart(0)).args, "--session-id");
}

async function startSessionAfterLaunch(
  app: ElectronApplication,
  page: Page,
  platform: ScriptRepo,
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, TITLE);
  await page.getByRole("button", { name: /Trust and run/u }).click();
  return argumentAfter((await nextClaudeStart(0)).args, "--session-id");
}

async function turnTaskOff(page: Page): Promise<void> {
  const running = claudes();
  leftovers.push(...running);
  await showTaskView(page, TITLE);
  await expect(page).toHaveURL(TASK_VIEW);
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect.poll(() => alive(running)).toEqual([]);
  await expect(taskRow(page, `${TITLE}, off`)).toBeVisible();
}

async function startsNothingMore(page: Page, starts: number): Promise<void> {
  await page.waitForTimeout(LONGER_THAN_A_WAKE_MS);
  expect(claudeStarts()).toHaveLength(starts);
}

test("a task that is off is dimmed with an off pill, and a click on one of its sessions turns it on and resumes that session alone", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const conversation = await startSession(app, page, platform);
    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: "New session" })
      .click();
    await submitSession(page, OTHER);
    await nextClaudeStart(1);
    await turnTaskOff(page);

    const task = taskRow(page, `${TITLE}, off`);
    await expect(task.getByText("off", { exact: true })).toBeVisible();
    await expect(task.getByRole("button")).toHaveCount(0);
    await expect(task.getByRole("link")).toHaveCSS("opacity", "0.65");
    await expect(sessionRow(page, `${OTHER}, off`).getByRole("link")).toHaveCSS(
      "opacity",
      "0.65",
    );

    await sessionRow(page, `${TITLE}, off`).click();

    const resumed = await nextClaudeStart(2);
    expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(page).toHaveURL(SESSION_URL);
    await expect(sessionTerminal(page)).toBeVisible();
    await expect(taskRow(page, TITLE)).toBeVisible();
    await expect(taskRow(page, TITLE).getByText("off")).toHaveCount(0);
    await expect(sessionRow(page, TITLE)).toHaveAccessibleName(TITLE);
    await expect(sessionRow(page, OTHER)).toHaveAccessibleName(`${OTHER}, off`);
    await startsNothingMore(page, 3);
  });
});

test("Resume asked while the Claude of the task just turned off still ends starts a new one once it is gone", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const conversation = await startSession(app, page, platform);
      await expectTerminalText(page, "fake claude");
      const former = claudes();
      leftovers.push(...former);

      await taskRow(page, TITLE).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Turn off" }).click();
      await resumeButton(page).click();

      const resumed = await nextClaudeStart(1);
      expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(alive(former)).toEqual([]);
      await expect(sessionTerminal(page)).toBeVisible();
      await expectTerminalText(page, "fake claude");
      await startsNothingMore(page, 2);
    },
    { env: claudeSlowToEnd() },
  );
});

test("the arrows and the double click that renames wake no session, and Enter on its row does", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const conversation = await startSession(app, page, platform);
    await turnTaskOff(page);

    await sessionRow(page, `${TITLE}, off`).dblclick();
    await expect(
      page.getByRole("textbox", { name: "Session title" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await startsNothingMore(page, 1);
    await expect(sessionOffBar(page, TASK_OFF)).toBeVisible();

    await showTaskView(page, TITLE);
    await expect(page).toHaveURL(TASK_VIEW);
    await page.keyboard.press("ArrowDown");
    await expect(sessionRow(page, TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await startsNothingMore(page, 1);
    await expect(page).toHaveURL(TASK_VIEW);
    await expect(sessionRow(page, TITLE)).toHaveAccessibleName(`${TITLE}, off`);

    await page.keyboard.press("Enter");

    const resumed = await nextClaudeStart(1);
    expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(page).toHaveURL(SESSION_URL);
    await expectTerminalText(page, "fake claude");
  });
});

test("a session the page comes back on, by the history or after a reload, stays off behind its bar, and Resume wakes it", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const conversation = await startSession(app, page, platform);
    await expectTerminalText(page, "fake claude");
    await turnTaskOff(page);

    await page.goBack();
    await expect(page).toHaveURL(SESSION_URL);
    await expect(sessionOffBar(page, TASK_OFF)).toBeVisible();
    await page.reload();

    await expect(page).toHaveURL(SESSION_URL);
    await expect(sessionOffBar(page, TASK_OFF)).toBeVisible();
    await expect(sessionRow(page, TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await startsNothingMore(page, 1);
    await expect(sessionRow(page, TITLE)).toHaveAccessibleName(`${TITLE}, off`);

    await resumeButton(page).click();

    const resumed = await nextClaudeStart(1);
    expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(sessionOffBar(page, TASK_OFF)).toHaveCount(0);
    await expect(sessionTerminal(page)).toBeVisible();
  });
});

test("a click on a session that is off, in a page that never showed it, keeps its conversation on screen until the resumed claude draws", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page, platform);
      await expectTerminalText(page, "fake claude");
      await turnTaskOff(page);
      await page.reload();
      await expect(page).toHaveURL(TASK_VIEW);

      await countBlankFrames(page);
      await page
        .getByRole("region", { name: "Sessions" })
        .getByRole("link", { name: TITLE })
        .click();

      const waking = page.getByRole("status").filter({ hasText: "Waking…" });
      const conversation = page.locator("[inert] > div > .xterm");
      await expect(waking).toBeVisible();
      await expect(conversation).toBeVisible();
      await expect(sessionTerminal(page)).toBeVisible();
      await expect(waking).toBeVisible();
      await expect(conversation).toBeVisible();

      await expectTerminalText(page, "fake claude");
      await expect(waking).toHaveCount(0);
      await expect(conversation).toHaveCount(0);
      await expect(sessionTerminal(page)).toBeVisible();
      expect(await blankFrames(page)).toBe(0);
    },
    { env: claudeSlowToResume() },
  );
});

test("a second click while a session wakes resumes it once, behind Waking and its last screen", async () => {
  const platform = keep(repoWithLaunch(SLOW_LAUNCH));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const conversation = await startSessionAfterLaunch(app, page, platform);
    await expectTerminalText(page, "fake claude");
    await page.keyboard.type("last-words");
    await page.keyboard.press("Enter");
    await expect(terminalScreen(page)).toContainText("echo:last-words");
    await turnTaskOff(page);

    await sessionRow(page, `${TITLE}, off`).click();

    const waking = page.getByRole("status").filter({ hasText: "Waking…" });
    await expect(waking).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toHaveCount(0);
    await expect(page.locator(".xterm-screen")).toBeVisible();
    await expect(sessionTerminal(page)).toHaveCount(0);
    await sessionRow(page, TITLE).click();

    const resumed = await nextClaudeStart(1);
    expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(waking).toHaveCount(0);
    await expect(sessionTerminal(page)).toBeVisible();
    await startsNothingMore(page, 2);
    expect(
      readFileSync(
        join(await worktreeOf(app, SLUG), ".verdikt", "launches"),
        "utf8",
      ),
    ).toBe("launched\nlaunched\n");
  });
});

test("a session that wakes leaves the keyboard in the list to a user who went on there, and takes it once they click its row", async () => {
  const platform = keep(repoWithLaunch(SLOW_LAUNCH));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSessionAfterLaunch(app, page, platform);
    await expectTerminalText(page, "fake claude");
    await turnTaskOff(page);
    const tree = page.getByRole("tree", { name: "Tasks" });
    const input = sessionTerminal(page).locator(".xterm-helper-textarea");

    await showTaskView(page, TITLE);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(SESSION_URL);
    await page.keyboard.press("ArrowUp");
    await nextClaudeStart(1);
    await expectTerminalText(page, "fake claude");

    await expect(tree).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(sessionRow(page, TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await sessionRow(page, TITLE).click();
    await expect(input).toBeFocused();
    await page.keyboard.type("back-to-it");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "echo:back-to-it");

    await turnTaskOff(page);
    await sessionRow(page, `${TITLE}, off`).click();
    await nextClaudeStart(2);
    await expect(input).toBeFocused();
    await page.keyboard.type("at-once");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "echo:at-once");
  });
});

test("a wake whose launch fails starts no claude, says why with Retry and Start new conversation, and Retry resumes the session", async () => {
  const platform = keep(repoWithLaunch(FAILS_THE_SECOND_TIME));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const conversation = await startSessionAfterLaunch(app, page, platform);
    await expectTerminalText(page, "fake claude");
    await turnTaskOff(page);

    await sessionRow(page, `${TITLE}, off`).click();

    await expect(page.getByRole("alert")).toContainText(
      "launch failed, so the agent has not started.",
    );
    await expect(
      page.getByRole("link", { name: "Start new conversation" }),
    ).toHaveAttribute("href", /\/tasks\/[0-9a-f-]{36}\/new-session$/u);
    await expect(sessionTerminal(page)).toHaveCount(0);
    await startsNothingMore(page, 1);

    await page.getByRole("button", { name: "Retry", exact: true }).click();

    const resumed = await nextClaudeStart(1);
    expect(resumed.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expectTerminalText(page, "fake claude");
  });
});
