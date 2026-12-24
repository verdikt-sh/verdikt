import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { alive, hardKill, registeredPids } from "@repo/host/test/process-probe";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitTask,
} from "./new-task-screen.js";
import {
  homeOf,
  launchLog,
  portIn,
  repoWithLaunch,
  repoWithoutLaunch,
  type ScriptRepo,
  taskShell,
} from "./script-tasks.js";
import { installTerminalProbe, refusalToOpenShell } from "./terminal-probe.js";
import { terminalScreen } from "./terminal-screen.js";

const WAITS_FOR_GO = [
  "#!/bin/sh",
  'echo "port=$VERDIKT_PORT"',
  "while [ ! -e .verdikt/go ]; do sleep 0.1; done",
  "",
].join("\n");
const FAILS = "#!/bin/sh\necho broken >&2\nexit 3\n";
const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function keep(made: ScriptRepo): ScriptRepo {
  scratch.push(made);
  return made;
}

async function runInShell(page: Page, command: string): Promise<void> {
  await expect(terminalScreen(page)).toContainText(/\S/u);
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
}

async function shellSays(page: Page, pattern: RegExp): Promise<string> {
  await expect(terminalScreen(page)).toContainText(pattern);
  const text = (await terminalScreen(page).textContent()) ?? "";
  return pattern.exec(text)?.[1] ?? "";
}

test("after launch passes, the task's shell opens by itself in the worktree with the port of the log, is the same shell after leaving the route, and dies with the app", async () => {
  const platform = keep(repoWithLaunch(WAITS_FOR_GO));
  const userData = test.info().outputPath("user-data");
  let shell: number | null = null;
  try {
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitTask(page, "Fix the login");
      await page.getByRole("button", { name: /Trust and run/u }).click();
      const log = launchLog(page);
      await expect(log).toContainText("port=");
      const port = await portIn(log);
      await expect(taskShell(page)).toHaveCount(0);
      const worktree = join(home, "Verdikt", "worktrees", "platform");
      writeFileSync(join(worktree, "fix-the-login", ".verdikt", "go"), "");

      await expect(taskShell(page)).toBeVisible();
      await runInShell(
        page,
        'echo "port:$VERDIKT_PORT"; echo "cwd:$PWD"; echo "pid:$$"',
      );
      await expect(terminalScreen(page)).toContainText(`port:${String(port)}`);
      await expect(terminalScreen(page)).toContainText(
        `cwd:${join(worktree, "fix-the-login")}`,
      );
      shell = Number(await shellSays(page, /pid:(\d+)/u));
      expect(alive([shell])).toEqual([shell]);

      await openNewTask(app, page);
      await expect(taskShell(page)).toHaveCount(0);
      await page.goBack();
      await page.goBack();
      await expect(taskShell(page)).toBeVisible();
      await expect(terminalScreen(page)).toContainText(`pid:${String(shell)}`);
      await runInShell(page, 'echo "again:$$"');
      await expect(terminalScreen(page)).toContainText(
        `again:${String(shell)}`,
      );

      await app.close();
    });
    await expect.poll(() => alive(shell === null ? [] : [shell])).toEqual([]);
    expect(registeredPids(userData)).toEqual([]);
  } finally {
    if (shell !== null) hardKill([shell]);
  }
});

test("without launch.sh the task's shell opens with a port of its own; exit says so, and Open a shell opens another", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login");

    await expect(taskShell(page)).toBeVisible();
    await runInShell(page, 'echo "port:$VERDIKT_PORT"');
    const port = Number(await shellSays(page, /port:(\d+)/u));
    expect(port).toBeGreaterThanOrEqual(4300);
    expect(port % 10).toBe(0);

    await runInShell(page, "exit");
    const open = page.getByRole("button", { name: "Open a shell" });
    await expect(open).toBeVisible();
    await expect(taskShell(page).getByRole("status")).toHaveText(
      "The shell ended.",
    );
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await page.emulateMedia({ colorScheme: "light" });

    await open.click();
    await expect(terminalScreen(page)).toBeVisible();
    await runInShell(page, 'echo "back:$VERDIKT_PORT"');
    await expect(terminalScreen(page)).toContainText(`back:${String(port)}`);
  });
});

test("after launch fails no shell opens, and the host refuses one with SCRIPT.LAUNCH_NOT_PASSED", async () => {
  const platform = keep(repoWithLaunch(FAILS));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await expect(page.getByRole("link", { name: "New task" })).toBeVisible();
    await installTerminalProbe(page, test.info().outputPath("probe"));
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const taskId = await submitTask(page, "Fix the login");
    await page.getByRole("button", { name: /Trust and run/u }).click();
    await expect(
      launchLog(page).getByText(/^launch\.sh exited with code 3 after /u),
    ).toBeVisible();

    const refusal = await refusalToOpenShell(page, taskId);

    expect(refusal).toBe("SCRIPT.LAUNCH_NOT_PASSED");
    await expect(taskShell(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Run again" })).toBeVisible();
  });
});
