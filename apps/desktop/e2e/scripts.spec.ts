import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { alive, hardKill, registeredPids } from "@repo/host/test/process-probe";

import { git } from "./git-repo.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { lastPid, pidsSaying } from "./log-files.js";
import {
  addGitRepository,
  openNewTask,
  openTaskWork,
  prompt,
  startQuestion,
  submitSession,
  submitTask,
  trustAndStart,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  launchLog,
  portIn,
  repoAskingInItsTask,
  repoWithLaunch,
  type ScriptRepo,
  taskShell,
  trustDialog,
  writeLaunch,
} from "./script-tasks.js";

const WAITS_FOR_GO = [
  "#!/bin/sh",
  'echo "port=$VERDIKT_PORT"',
  "echo ran > .verdikt/ran",
  "while [ ! -e .verdikt/go ]; do sleep 0.1; done",
  "echo done",
  "",
].join("\n");
const FAILS = [
  "#!/bin/sh",
  "n=$(cat .verdikt/attempts 2>/dev/null || echo 0)",
  "n=$((n + 1))",
  "echo $n > .verdikt/attempts",
  'echo "attempt $n"',
  'echo "Error: bind for 0.0.0.0:5432 failed" >&2',
  'echo "port is already allocated" >&2',
  "exit 3",
  "",
].join("\n");
const LEAVES_A_SERVER = [
  "#!/bin/sh",
  "sleep 300 &",
  "echo $! > .verdikt/server.pid",
  "echo started",
  "",
].join("\n");
const FLOODS = [
  "#!/bin/sh",
  "i=0",
  'while [ "$i" -lt 20000 ]; do echo "line $i"; i=$((i + 1)); done',
  "while [ ! -e .verdikt/go ]; do sleep 0.1; done",
  "",
].join("\n");
const LONG = [
  "#!/bin/sh",
  ...Array.from({ length: 498 }, (_, n) => `: step ${String(n + 2)}`),
  "echo long done",
  "",
].join("\n");
const NOT_FOUND = [
  "#!/bin/sh",
  "echo before",
  "verdikt-no-such-command --version",
  "",
].join("\n");
const RECORDS_ITSELF = [
  "#!/bin/sh",
  "echo $$ > .verdikt/launch.pid",
  "echo waiting",
  "while [ ! -e .verdikt/go ]; do sleep 0.1; done",
  "",
].join("\n");
const PASSES = "#!/bin/sh\necho ok\n";
const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repo(
  script: string,
  options: { executable?: boolean } = {},
): ScriptRepo {
  const made = repoWithLaunch(script, options);
  scratch.push(made);
  return made;
}

function repoAskingLate(
  script: string,
  options: { executable?: boolean } = {},
): ScriptRepo {
  const made = repoAskingInItsTask(script, options);
  scratch.push(made);
  return made;
}

async function scanBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAccessibilityViolations(page, { electron: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

function worktreeOf(home: string, slug: string): string {
  return join(home, "Verdikt", "worktrees", "platform", slug);
}

test("a launch.sh first read in the worktree asks there; Don't run and Esc run nothing; ⌘↵ runs it with its ports, and a second task of the repo does not ask", async () => {
  const platform = repoAskingLate(WAITS_FOR_GO, { executable: false });
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login");
    const first = worktreeOf(home, "fix-the-login");

    const dialog = trustDialog(page);
    await expect(dialog).toContainText("Run launch.sh from platform?");
    await expect(dialog).toContainText("platform/.verdikt/launch.sh");
    await expect(dialog).toContainText("5 lines");
    await expect(dialog).toContainText("while [ ! -e .verdikt/go ]");
    await expect(page.getByRole("button", { name: "Don't run" })).toBeFocused();
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Don't run" }).click();
    const notRun = page.getByRole("region", { name: "Scripts not run" });
    await expect(notRun).toContainText(
      "launch did not run, so the agent has not started",
    );
    await expect(notRun).toContainText(
      "~/Verdikt/worktrees/platform/fix-the-login",
    );
    await scanBothThemes(page);
    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(notRun).toContainText("launch did not run");
    expect(existsSync(join(first, ".verdikt", "ran"))).toBe(false);

    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    const log = launchLog(page);
    await expect(log).toContainText(
      "~/Verdikt/worktrees/platform/fix-the-login · VERDIKT_PORT=",
    );
    await expect(log).toContainText("$ .verdikt/launch.sh");
    await expect(log).toContainText("port=");
    await expect(
      page.getByText("Running launch.sh. The agent starts when it passes."),
    ).toBeVisible();
    const firstPort = await portIn(log);
    expect(readFileSync(join(first, ".verdikt", "ran"), "utf8")).toBe("ran\n");
    writeFileSync(join(first, ".verdikt", "go"), "");
    await expect(taskShell(page)).toBeVisible();

    await openNewTask(app, page);
    await submitTask(page, "Add billing");
    await expect(launchLog(page)).toContainText("port=");
    await expect(trustDialog(page)).toHaveCount(0);
    const secondPort = await portIn(launchLog(page));
    writeFileSync(join(worktreeOf(home, "add-billing"), ".verdikt", "go"), "");
    await expect(taskShell(page)).toBeVisible();

    expect(firstPort % 10).toBe(0);
    expect(secondPort % 10).toBe(0);
    expect(Math.abs(secondPort - firstPort)).toBeGreaterThanOrEqual(10);
  });
});

test("a launch that exits 3 shows its log and its error lines, says the agent has not started, and runs again; a changed script asks again with its diff", async () => {
  const platform = repo(FAILS);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login", { trusting: true });

    const log = launchLog(page);
    await expect(log).toContainText("attempt 1");
    await expect(log.getByText("port is already allocated")).toHaveClass(
      /text-destructive/u,
    );
    await expect(
      log.getByText(/^launch\.sh exited with code 3 after /u),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
      "launch failed, so the agent has not started.",
    );
    await scanBothThemes(page);

    await page.getByRole("button", { name: "Run again" }).click();
    await expect(log).toContainText("attempt 2");
    await expect(
      log.getByText(/^launch\.sh exited with code 3 after /u),
    ).toBeVisible();

    const worktree = worktreeOf(home, "fix-the-login");
    writeLaunch(worktree, "#!/bin/sh\necho fixed > .verdikt/fixed\n");
    await page.getByRole("button", { name: "Run again" }).click();
    const dialog = trustDialog(page);
    await expect(dialog).toContainText(
      "launch.sh changed since you trusted it",
    );
    await expect(dialog).toContainText("+1 \u22127");
    const changes = dialog.getByRole("region", {
      name: "Changes to launch.sh",
    });
    await expect(changes.locator("[data-change=same]")).toHaveText(
      " 1  1 #!/bin/sh",
    );
    await expect(changes.locator("[data-change=removed]").first()).toHaveText(
      " 2   -n=$(cat .verdikt/attempts 2>/dev/null || echo 0)",
    );
    await expect(changes.locator("[data-change=removed]").last()).toHaveText(
      " 8   -exit 3",
    );
    await expect(changes.locator("[data-change=added]")).toHaveText(
      "    2+echo fixed > .verdikt/fixed",
    );
    await scanBothThemes(page);
    expect(existsSync(join(worktree, ".verdikt", "fixed"))).toBe(false);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(taskShell(page)).toBeVisible();
    expect(existsSync(join(worktree, ".verdikt", "fixed"))).toBe(true);
  });
});

test("the script shown and run is the one of the worktree, when the main checkout sits on an old commit", async () => {
  const platform = repo("#!/bin/sh\necho from the old commit\n");
  writeLaunch(platform.root, "#!/bin/sh\necho from origin main\n");
  commitAll(platform.root, "change launch.sh");
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(
    platform.root,
    "symbolic-ref",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/main",
  );
  git(platform.root, "reset", "--quiet", "--hard", "HEAD~1");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await prompt(page).fill("Fix the login");
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(startQuestion(page)).toContainText("echo from origin main");
    await expect(startQuestion(page)).not.toContainText("old commit");
    await trustAndStart(page);
    await expect(
      page.getByRole("link", { name: "Fix the login" }).first(),
    ).toBeVisible();
    await expect(trustDialog(page)).toHaveCount(0);
  });
});

test("what a passed launch leaves running is stopped with the app, and nothing stays on record", async () => {
  const platform = repo(LEAVES_A_SERVER);
  const userData = test.info().outputPath("user-data");
  let server: number | null = null;
  try {
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitTask(page, "Fix the login", { trusting: true });
      await expect(taskShell(page)).toBeVisible();
      server = Number(
        readFileSync(
          join(worktreeOf(home, "fix-the-login"), ".verdikt", "server.pid"),
          "utf8",
        ),
      );
      expect(alive([server])).toEqual([server]);

      await app.close();
    });
    await expect.poll(() => alive(server === null ? [] : [server])).toEqual([]);
    expect(registeredPids(userData)).toEqual([]);
  } finally {
    if (server !== null) hardKill([server]);
  }
});

test("a launch that writes 20,000 lines is read once by each page, followed by one stream, and keeps only its last lines on screen", async () => {
  const platform = repoAskingLate(FLOODS);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await watchHostCalls(app);
    const home = await homeOf(app);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const callsTo = async (procedure: string): Promise<number> =>
      (await hostCalls(page)).filter((call) => call.procedure === procedure)
        .length;
    const { taskId } = await submitSession(page, "Fix the login");
    await expect(trustDialog(page)).toBeVisible();
    await openTaskWork(page, taskId);
    await expect.poll(() => callsTo("script.get")).toBe(2);
    await expect(trustDialog(page)).toBeVisible();
    const before = await callsTo("script.watchRun");
    await page.getByRole("button", { name: /Trust and run/u }).click();

    const log = launchLog(page);
    await expect(log.getByText("line 19999", { exact: true })).toBeVisible();
    expect(await callsTo("script.get")).toBe(2);
    expect((await callsTo("script.watchRun")) - before).toBe(1);
    expect(await log.locator(".whitespace-pre").count()).toBeLessThan(80);
    await log.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(log).toContainText("earlier lines of the log were dropped");
    await expect(log.getByText("line 15000", { exact: true })).toBeVisible();
    writeFileSync(
      join(worktreeOf(home, "fix-the-login"), ".verdikt", "go"),
      "",
    );
    await expect(taskShell(page)).toBeVisible();
  });
});

test("a launch.sh of 500 lines keeps its header and both buttons in the window, mounts only what it shows, and answers Esc and ⌘↵", async () => {
  const platform = repoAskingLate(LONG);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login");

    const dialog = trustDialog(page);
    await expect(dialog).toContainText("500 lines");
    await expect(
      dialog.getByRole("heading", { name: "Run launch.sh from platform?" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Don't run" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: /Trust and run/u }),
    ).toBeInViewport();
    const script = dialog.getByRole("region", { name: "launch.sh" });
    await expect(script.getByText("#!/bin/sh")).toBeVisible();
    expect(await script.getByText(/^: step /u).count()).toBeLessThan(80);

    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("region", { name: "Scripts not run" }),
    ).toContainText("launch did not run");
    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(taskShell(page)).toBeVisible();
  });
});

test("a launch that calls a command it cannot find shows the PATH it ran with", async () => {
  const platform = repo(NOT_FOUND);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login", { trusting: true });

    const log = launchLog(page);
    await expect(
      log.getByText(/^launch\.sh exited with code 127 after /u),
    ).toBeVisible();
    await expect(log.getByText("PATH seen by launch.sh:")).toBeVisible();
    await expect(log.getByText(/^\/[^ ]*\/bin(:|$)/u)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
      "launch failed, so the agent has not started.",
    );
  });
});

test("a launch cut short by the host dying shows as failed with Run again once the host is back, and the script is dead", async () => {
  const platform = repo(RECORDS_ITSELF);
  const userData = test.info().outputPath("user-data");
  let script: number | null = null;
  try {
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitTask(page, "Fix the login", { trusting: true });
      const log = launchLog(page);
      await expect(log).toContainText("waiting");
      const worktree = worktreeOf(home, "fix-the-login");
      script = Number(
        readFileSync(join(worktree, ".verdikt", "launch.pid"), "utf8"),
      );
      expect(alive([script])).toEqual([script]);

      const hosts = pidsSaying(userData, "host ready").length;
      const host = lastPid(userData, "host ready");
      process.kill(host, "SIGKILL");
      await expect.poll(() => alive([host])).toEqual([]);
      await expect
        .poll(() => pidsSaying(userData, "host ready"))
        .toHaveLength(hosts + 1);

      await expect(
        log.getByText("launch.sh was cut short when Verdikt quit"),
      ).toBeVisible();
      await expect(page.getByRole("alert")).toContainText(
        "launch failed, so the agent has not started.",
      );
      await expect
        .poll(() => alive(script === null ? [] : [script]))
        .toEqual([]);
      writeFileSync(join(worktree, ".verdikt", "go"), "");
      await page.getByRole("button", { name: "Run again" }).click();
      await expect(taskShell(page)).toBeVisible();
    });
  } finally {
    if (script !== null) hardKill([script]);
  }
});

test("Settings › Scripts lists the repo once trusted, Revoke drops it and makes the next task ask again, and How scripts work leads there", async () => {
  const platform = repoAskingLate(PASSES);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitTask(page, "Fix the login");
    await page.getByRole("button", { name: "Don't run" }).click();

    await page.getByRole("link", { name: "How scripts work" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scripts");
    const trusted = page.getByRole("list", { name: "Repositories you trust" });
    await expect(page.getByText("None yet.")).toBeVisible();
    await page.goBack();
    await page.getByRole("button", { name: "Review the script" }).click();
    await expect(trustDialog(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(taskShell(page)).toBeVisible();

    await page.goForward();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scripts");
    await expect(trusted.getByRole("listitem")).toHaveText(
      /^platform\s*launch\.sh\s*Revoke$/u,
    );
    await expect(page.getByText(".verdikt/launch.sh")).toBeInViewport();
    await scanBothThemes(page);
    await page.getByRole("button", { name: "Revoke platform" }).click();
    await expect(trusted).toBeHidden();
    await expect(page.getByText("None yet.")).toBeVisible();

    await page.keyboard.press("Escape");
    await openNewTask(app, page);
    await submitTask(page, "Add billing");
    await expect(trustDialog(page)).toContainText(
      "Run launch.sh from platform?",
    );
  });
});
