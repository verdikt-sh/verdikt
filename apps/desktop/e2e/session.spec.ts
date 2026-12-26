import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { claudeSettings, fakeClaudeState } from "./fake-claude.js";
import { installHostClientProbe, keepFastMode } from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  menuButton,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import {
  repoWithLaunch,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  retryButton,
  sessionFailedBar,
  sessionOffBar,
  sessionRow,
  sessionTerminal,
  worktreeOf,
} from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const PROMPT = "Fix the login\n\n-v and --help both fail";
const TITLE = "Fix the login";
const SLUG = "fix-the-login";
const SESSION_URL = /\/tasks\/[0-9a-f-]{36}\/sessions\/[0-9a-f-]{36}$/u;
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const COUNTS_LAUNCHES = "#!/bin/sh\necho launched >> .verdikt/launches\n";
const TASK_OFF = /This task is off\. Its worktree and branch are kept\./u;
const SCREEN_IS_KEPT_WITHIN_MS = 3000;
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

async function typeLine(page: Page, text: string): Promise<void> {
  await expect(terminalScreen(page)).toContainText("fake claude");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function startSession(
  app: ElectronApplication,
  page: Page,
  { platform, trusting = false }: { platform: ScriptRepo; trusting?: boolean },
): Promise<{ taskId: string; sessionId: string }> {
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  return submitSession(page, PROMPT, { trusting });
}

async function openTaskView(page: Page): Promise<void> {
  await page
    .getByRole("banner")
    .getByRole("link", { name: TITLE, exact: true })
    .click();
  await expect(page).toHaveURL(TASK_VIEW);
}

test("New task starts the session's claude in the worktree, with the conversation imposed, Opus at a high effort and the prompt last, and its row opens it again", async () => {
  const platform = keep(repoWithoutLaunch());
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    const { taskId, sessionId } = await startSession(app, page, { platform });

    await expect(page).toHaveURL(SESSION_URL);
    await expect(sessionTerminal(page)).toBeVisible();
    await expectTerminalText(page, "fake claude");
    const start = await nextClaudeStart(0);
    expect(start.args).toEqual([
      "--session-id",
      expect.stringMatching(UUID),
      "--model",
      "opus",
      "--effort",
      "high",
      "--settings",
      expect.any(String),
      "--plugin-dir",
      join(userData, "agent-plugin"),
      "--append-system-prompt",
      expect.stringMatching(/^You are running inside Verdikt/u),
      "--",
      PROMPT,
    ]);
    const settings = claudeSettings(start.args);
    expect(settings).not.toHaveProperty("fastMode");
    expect(settings).toHaveProperty(
      ["hooks", "Stop", "0", "hooks", "0", "url"],
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/hook\/Stop$/u),
    );
    expect(argumentAfter(start.args, "--session-id")).not.toBe(sessionId);
    expect(start.cwd).toBe(await worktreeOf(app, SLUG));
    await expect(
      page.getByRole("banner").getByText(TITLE, { exact: true }),
    ).toHaveCount(2);

    await openTaskView(page);
    await sessionRow(page, TITLE).click();

    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/sessions/${sessionId}$`, "u"),
    );
    await expect(sessionRow(page, TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(sessionTerminal(page)).toBeVisible();
    expect(claudeStarts()).toHaveLength(1);
  });
});

test("the permission mode Ask passes --permission-mode default, and the fast mode kept on passes one --settings on Opus", async () => {
  const platform = keep(repoWithoutLaunch());
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(
          page.getByRole("link", { name: "New task" }),
        ).toBeVisible();
        await installHostClientProbe(page, test.info().outputPath("probe"));
        await keepFastMode(page);
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await openNewTask(app, page);
        await menuButton(page, "Permissions").click();
        await page.getByRole("menuitemradio", { name: /^Ask/u }).click();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await addGitRepository(app, page, platform.root);

        await submitSession(page, PROMPT);

        const start = await nextClaudeStart(0);
        expect(argumentAfter(start.args, "--permission-mode")).toBe("default");
        expect(start.args.filter((arg) => arg === "--settings")).toHaveLength(
          1,
        );
        expect(claudeSettings(start.args)).toMatchObject({
          fastMode: true,
          hooks: { Stop: expect.any(Array) },
        });
        expect(start.args.slice(-2)).toEqual(["--", PROMPT]);
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("turning the task off kills its claude and a tool it detached, and a click on its session turns the task on, runs launch again, then resumes the same conversation", async () => {
  const platform = keep(repoWithLaunch(COUNTS_LAUNCHES));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page, { platform, trusting: true });
    await expectTerminalText(page, "fake claude");
    const first = await nextClaudeStart(0);
    const conversation = argumentAfter(first.args, "--session-id");
    const [claude] = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    await typeLine(page, "detach");
    await expect(terminalScreen(page)).toContainText(/detached:\d+/u);
    const detached = Number(
      /detached:(\d+)/u.exec(
        (await terminalScreen(page).textContent()) ?? "",
      )?.[1],
    );
    const tree = [claude ?? 0, detached];
    leftovers.push(...tree);
    expect(alive(tree)).toEqual(tree);

    await openTaskView(page);
    await page.getByRole("button", { name: "Turn off", exact: true }).click();

    await expect.poll(() => alive(tree)).toEqual([]);
    await sessionRow(page, `${TITLE}, off`).click();
    await expect(page).toHaveURL(SESSION_URL);

    const second = await nextClaudeStart(1);
    expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
    expect(argumentAfter(second.args, "--model")).toBe("opus");
    expect(argumentAfter(second.args, "--effort")).toBe("high");
    expect(second.args).not.toContain("--");
    const worktree = await worktreeOf(app, SLUG);
    expect(second.cwd).toBe(worktree);
    expect(readFileSync(join(worktree, ".verdikt", "launches"), "utf8")).toBe(
      "launched\nlaunched\n",
    );
    await expect(sessionOffBar(page, TASK_OFF)).toHaveCount(0);
    await expect(sessionTerminal(page)).toBeVisible();
  });
});

test("a click on a session of a task that is off starts claude again when the claude before it left cleanly on the hangup", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page, { platform });
      await expectTerminalText(page, "fake claude");
      const conversation = argumentAfter(
        (await nextClaudeStart(0)).args,
        "--session-id",
      );
      const claude = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
      leftovers.push(...claude);

      await openTaskView(page);
      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      await expect.poll(() => alive(claude)).toEqual([]);
      await sessionRow(page, `${TITLE}, off`).click();

      const second = await nextClaudeStart(1);
      expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
      await expect(sessionOffBar(page, TASK_OFF)).toHaveCount(0);
      await expect(sessionTerminal(page)).toBeVisible();
    },
    { env: { FAKE_AGENT_HUP: "exit" } },
  );
});

test("a claude that exits by itself with an error turns its session off, and Retry resumes the same conversation", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page, { platform });
    await expectTerminalText(page, "fake claude");
    const conversation = argumentAfter(
      (await nextClaudeStart(0)).args,
      "--session-id",
    );

    await typeLine(page, "fail-later 0");

    await expect(sessionFailedBar(page)).toBeVisible();
    await expect(sessionRow(page, TITLE)).toHaveAccessibleName(`${TITLE}, off`);
    await retryButton(page).click();

    const second = await nextClaudeStart(1);
    expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
    await expect(sessionFailedBar(page)).toHaveCount(0);
    await expectTerminalText(page, "fake claude");
  });
});

test("a resumed claude is given the size of the panel, the one the first claude drew on", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page, { platform });
    const sizeAfter = async (marker: string): Promise<string | null> =>
      new RegExp(`echo:${marker}[\\s\\S]*?size:(\\d+x\\d+)`, "u").exec(
        (await terminalScreen(page).textContent()) ?? "",
      )?.[1] ?? null;
    await typeLine(page, "first-claude");
    await typeLine(page, "size");
    await expect.poll(() => sizeAfter("first-claude")).not.toBeNull();
    const first = await sizeAfter("first-claude");
    expect(first).not.toBe("80x24");
    await typeLine(page, "fail-later 0");
    await expect(sessionFailedBar(page)).toBeVisible();

    await retryButton(page).click();
    await nextClaudeStart(1);
    await expect(sessionFailedBar(page)).toHaveCount(0);
    await expect(
      sessionTerminal(page).locator(".xterm-helper-textarea"),
    ).toBeFocused();
    await typeLine(page, "resumed-claude");
    await typeLine(page, "size");

    await expect.poll(() => sizeAfter("resumed-claude")).toBe(first);
  });
});

test("after a relaunch of the app the session is off, and a click on it resumes the same conversation", async () => {
  const platform = keep(repoWithoutLaunch());
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  let conversation = "";
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await startSession(app, page, { platform });
        await expectTerminalText(page, "fake claude");
        conversation = argumentAfter(
          (await nextClaudeStart(0)).args,
          "--session-id",
        );
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await showTaskView(page, TITLE);
        await expect(sessionRow(page, TITLE)).toHaveAccessibleName(
          `${TITLE}, off`,
        );
        expect(claudeStarts()).toHaveLength(1);
        await sessionRow(page, TITLE).click();

        const second = await nextClaudeStart(1);
        expect(second.args.slice(0, 2)).toEqual(["--resume", conversation]);
        await expectTerminalText(page, "fake claude");
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

async function writtenPixels(
  app: ElectronApplication,
  page: Page,
): Promise<number> {
  const screen = page
    .getByRole("region", { name: "Session" })
    .locator(".xterm-screen");
  const picture = (await screen.screenshot()).toString("base64");
  return app.evaluate(({ nativeImage }, encoded) => {
    const pixels = nativeImage
      .createFromBuffer(Buffer.from(encoded, "base64"))
      .toBitmap();
    let written = 0;
    for (let at = 4; at < pixels.length; at += 4) {
      if (pixels[at] !== pixels[0]) written += 1;
    }
    return written;
  }, picture);
}

for (const stopped of ["quit", "killed"] as const) {
  test(`a session shows its conversation behind its bar after the app was ${stopped}, and starts nothing`, async () => {
    const platform = keep(repoWithoutLaunch());
    const userData = test.info().outputPath("user-data");
    const testHome = prepareTestHome();
    try {
      await withApp(
        userData,
        async (app) => {
          const page = await app.firstWindow();
          await startSession(app, page, { platform });
          await typeLine(page, "the redirect is fixed");
          await expectTerminalText(page, "the redirect is fixed");
          if (stopped === "killed") {
            await app.evaluate(({ BrowserWindow }) => {
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.session.flushStorageData();
              }
            });
            await page.waitForTimeout(SCREEN_IS_KEPT_WITHIN_MS);
            app.process().kill("SIGKILL");
          }
        },
        { home: testHome },
      );

      await withApp(
        userData,
        async (app) => {
          const page = await reopenApp(app);

          await expect(sessionOffBar(page, TASK_OFF)).toBeVisible();
          await expect.poll(() => writtenPixels(app, page)).toBeGreaterThan(0);
          await page.waitForTimeout(LONGER_THAN_A_WAKE_MS);
          expect(claudeStarts()).toHaveLength(1);
        },
        { home: testHome },
      );
    } finally {
      rmSync(testHome.home, { recursive: true, force: true });
    }
  });
}

test("a relaunch opens on the session looked at last, off behind its bar and selected under its task, and wakes nothing", async () => {
  const platform = keep(repoWithoutLaunch());
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  let place = { taskId: "", sessionId: "" };
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        place = await startSession(app, page, { platform });
        await expectTerminalText(page, "fake claude");
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);

        await expect(page).toHaveURL(
          new RegExp(
            `/tasks/${place.taskId}/sessions/${place.sessionId}$`,
            "u",
          ),
        );
        await expect(sessionOffBar(page, TASK_OFF)).toBeVisible();
        const row = sessionRow(page, `${TITLE}, off`);
        await expect(row).toHaveAttribute("aria-selected", "true");
        await page.waitForTimeout(LONGER_THAN_A_WAKE_MS);
        expect(claudeStarts()).toHaveLength(1);
        await expect(row).toBeVisible();

        await openTaskView(page);
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);

        await expect(page).toHaveURL(
          new RegExp(`/tasks/${place.taskId}$`, "u"),
        );
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});
