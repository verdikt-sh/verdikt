import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import {
  alive,
  fakeAgent,
  hardKill,
  reportedAgents,
  requireWatchdog,
} from "@repo/host/test/process-probe";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  callOnceThePortCloses,
  installHostClientProbe,
  probedHostPid,
  probedReconnects,
} from "./host-client-probe.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  type LogLine,
  numberField,
  readLog,
  requireNumberField,
  waitForLine,
} from "./log-files.js";
import {
  addGitRepository,
  heading,
  openNewTask,
  prompt,
} from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, taskShell } from "./script-tasks.js";

const CRASH_TIMEOUT_MS = 5000;
const NO_ANSWER_AFTER_MS = 5000;
const BOOT_DEADLINE_MS = 8000;
const SLOW_TEST_MS = 90_000;
const REJECTION = "rejection nobody handles";
const SENTINEL_URL = "/no-such-procedure";
const STOPPED_TEXT = "Verdikt stopped unexpectedly several times.";
const NOT_SAVED_TEXT = "Couldn't save your change";
const APP_URL = "verdikt-app://app/";
const HEADER_HEIGHT_PX = 44;
const RECONNECTING_AFTER_MS = 2000;
const HOST_PROCESS_TITLE = "Verdikt Host";
const FROZEN_HOST_KEY = "frozenHostPid";
const BANNER_HEIGHT_PX = 40;
const INVALID_FRAMES = [
  `"garbage"`,
  `42`,
  `null`,
  `({})`,
  `({i:1})`,
  `({i:"1",t:"x"})`,
  `({i:"1",p:{u:"nope"}})`,
  `"{"`,
  `'{"i":"1","p":{"u":"bad url"}}'`,
  `new ArrayBuffer(3)`,
  `new Uint8Array([1,2,3])`,
  `new TextEncoder().encode('{"i":"1"}\\n').buffer`,
];

function logsOf(userData: string): string {
  return join(userData, "logs");
}

function isHostReady(line: LogLine): boolean {
  return line.service === "main" && line.msg === "host ready";
}

async function hostPidOf(userData: string): Promise<number> {
  return requireNumberField(
    await waitForLine(logsOf(userData), {
      file: "main.log",
      match: isHostReady,
    }),
    "pid",
  );
}

function readyPids(userData: string): number[] {
  return readLog(logsOf(userData), "main.log")
    .filter(isHostReady)
    .map((line) => requireNumberField(line, "pid"));
}

function linesSaying(userData: string, message: string): LogLine[] {
  return readLog(logsOf(userData), "main.log").filter(
    (line) => line.msg === message,
  );
}

async function replaceTheBlockingDialog(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ dialog }) => {
    dialog.showErrorBox = () => undefined;
  });
}

async function killTheHost(userData: string): Promise<void> {
  const before = readyPids(userData);
  const pid = before.at(-1);
  if (pid === undefined) {
    throw new Error("no host is ready to kill");
  }
  process.kill(pid, "SIGKILL");
  await expect.poll(() => alive([pid])).toEqual([]);
}

async function killTheHostUntilItIsBack(userData: string): Promise<void> {
  const count = readyPids(userData).length;
  await killTheHost(userData);
  await expect.poll(() => readyPids(userData)).toHaveLength(count + 1);
}

function writeWaitingFlow(home: string, gate: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(
    join(verdikt, "flows", "wait.yaml"),
    `description: Wait between two steps
steps:
  - run: ./scripts/wait.sh
    id: slow
  - run: ./scripts/after.sh
    id: after
`,
  );
  for (const [name, body] of [
    ["wait.sh", `echo waiting; while [ ! -f '${gate}' ]; do sleep 0.1; done`],
    ["after.sh", "echo after"],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), `#!/bin/sh\n${body}\n`, {
      mode: 0o755,
    });
  }
}

async function recordReconnectingBanner(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(globalThis, "reconnectingSince", null);
    new MutationObserver(() => {
      if (
        Reflect.get(globalThis, "reconnectingSince") === null &&
        document.body.textContent.includes("Reconnecting…")
      ) {
        Reflect.set(globalThis, "reconnectingSince", Date.now());
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

async function reconnectingBannerSince(page: Page): Promise<number | null> {
  const since: unknown = await page.evaluate(() =>
    Reflect.get(globalThis, "reconnectingSince"),
  );
  return typeof since === "number" ? since : null;
}

async function freezeTheNextHostAtSpawn(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(
    ({ utilityProcess }, { title, key }) => {
      const fork = utilityProcess.fork.bind(utilityProcess);
      utilityProcess.fork = (...args: Parameters<typeof fork>) => {
        const child = fork(...args);
        if (args[2]?.serviceName === title) {
          utilityProcess.fork = fork;
          child.once("spawn", () => {
            if (child.pid !== undefined) {
              process.kill(child.pid, "SIGSTOP");
              Reflect.set(globalThis, key, child.pid);
            }
          });
        }
        return child;
      };
    },
    { title: HOST_PROCESS_TITLE, key: FROZEN_HOST_KEY },
  );
}

async function frozenHostPidIfAny(
  app: ElectronApplication,
): Promise<number | null> {
  const pid: unknown = await app.evaluate(
    (_electron, key) => Reflect.get(globalThis, key),
    FROZEN_HOST_KEY,
  );
  return typeof pid === "number" ? pid : null;
}

async function frozenHostPid(app: ElectronApplication): Promise<number> {
  await expect.poll(() => frozenHostPidIfAny(app)).not.toBeNull();
  const pid = await frozenHostPidIfAny(app);
  if (pid === null) {
    throw new Error("no host was frozen");
  }
  return pid;
}

async function resumeTheFrozenHost(app: ElectronApplication): Promise<void> {
  const pid = await frozenHostPidIfAny(app);
  if (pid !== null) {
    process.kill(pid, "SIGCONT");
  }
}

async function expectUnderTheMainHeader(
  page: Page,
  banner: Locator,
): Promise<void> {
  const box = await banner.boundingBox();
  const sidebar = await page
    .getByRole("complementary", { name: "Sidebar" })
    .boundingBox();
  if (box === null || sidebar === null) {
    throw new Error("the banner or the sidebar is not on screen");
  }
  expect(box.y).toBeCloseTo(HEADER_HEIGHT_PX, 0);
  expect(box.height).toBeCloseTo(BANNER_HEIGHT_PX, 0);
  expect(box.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width - 1);
}

async function expectAtTheTopOfSettings(
  page: Page,
  banner: Locator,
): Promise<void> {
  const box = await banner.boundingBox();
  const pane = await page
    .getByRole("region", { name: "Settings" })
    .boundingBox();
  const nav = await page
    .getByRole("navigation", { name: "Settings" })
    .boundingBox();
  const title = await page
    .getByRole("heading", { level: 1, name: "Appearance" })
    .boundingBox();
  if (box === null || pane === null || nav === null || title === null) {
    throw new Error(
      "the banner, Settings' columns or its title is not on screen",
    );
  }
  expect(box.y).toBeCloseTo(pane.y + HEADER_HEIGHT_PX, 0);
  expect(box.height).toBeCloseTo(BANNER_HEIGHT_PX, 0);
  expect(box.x).toBeCloseTo(pane.x, 0);
  expect(box.x).toBeGreaterThanOrEqual(nav.x + nav.width - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(title.y);
}

async function loseTheHost(userData: string): Promise<void> {
  await hostPidOf(userData);
  for (let restart = 0; restart < 4; restart += 1) {
    await killTheHostUntilItIsBack(userData);
  }
  await killTheHost(userData);
}

async function requestPagePort(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(globalThis, "capturedPort", null);
    window.postMessage({ type: "verdikt:host-port-request" }, "*");
  });
  await page.waitForFunction(() => Reflect.get(globalThis, "capturedPort"));
}

async function postAfterwardAndAwaitAnswer(
  page: Page,
  frame: string,
  sentinel: string,
): Promise<void> {
  await page.evaluate(
    `new Promise((resolve) => {
      const port = globalThis.capturedPort;
      port.addEventListener("message", (event) => {
        if (typeof event.data === "string" && JSON.parse(event.data).i === ${JSON.stringify(sentinel)}) resolve();
      });
      port.start();
      port.postMessage(${frame});
      port.postMessage(${JSON.stringify(JSON.stringify({ i: sentinel, p: { u: SENTINEL_URL } }))});
    })`,
  );
}

function rejectionWhen(trigger: string): Record<string, string> {
  return {
    VERDIKT_TEST_AGENTS: JSON.stringify([{ reject: REJECTION, when: trigger }]),
  };
}

test.afterEach(() => {
  cleanCreatedTasks();
});

test.describe("a host that fails", () => {
  test.skip(process.platform === "win32", "uses a FIFO and POSIX signals");

  test("a rejection nobody handles crashes the host, and the new one answers the page", async () => {
    const userData = test.info().outputPath("user-data");
    const trigger = test.info().outputPath("reject-now");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(heading(page)).toBeVisible();
        const firstPid = await hostPidOf(userData);

        writeFileSync(trigger, "");

        const fatal = await waitForLine(logsOf(userData), {
          file: "main.log",
          match: (line) => line.msg === "host reported a fatal error",
          timeout: CRASH_TIMEOUT_MS,
        });
        expect(fatal.reason).toBe("crashed");
        await expect.poll(() => readyPids(userData)).toHaveLength(2);
        const secondPid = readyPids(userData).at(-1);
        expect(secondPid).not.toBe(firstPid);
        expect(alive([firstPid])).toEqual([]);
        await expect(heading(page)).toBeVisible();
        const failure = readLog(logsOf(userData), "host.log").find(
          (line) => line.msg === "host failed",
        );
        expect(JSON.stringify(failure)).toContain(REJECTION);
      },
      { env: rejectionWhen(trigger) },
    );
  });

  test("a host killed while a flow runs a step leaves that step stopped in the sidebar, which then follows its Retry to the end", async () => {
    const userData = test.info().outputPath("user-data");
    const gate = test.info().outputPath("slow-may-end");
    const platform = repoWithoutLaunch();
    try {
      await withApp(userData, async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        writeWaitingFlow(await homeOf(app), gate);
        await prompt(page).fill("/wait");
        await page.keyboard.press("ControlOrMeta+Enter");
        const step = page.getByRole("region", { name: "Step" });
        await expect(step).toContainText("waiting");
        const tree = page.getByRole("tree", { name: "Tasks" });
        const slow = tree.getByRole("treeitem", { level: 3, name: "slow" });
        const running = await slow.ariaSnapshot();

        await killTheHostUntilItIsBack(userData);

        const stopped = page
          .getByRole("alert")
          .filter({ hasText: "Step 1 was stopped" });
        await expect(stopped).toBeVisible();
        await expect.poll(() => slow.ariaSnapshot()).not.toBe(running);
        const shown = await slow.ariaSnapshot();
        await page.reload();
        await expect(stopped).toBeVisible();
        await expect.poll(() => slow.ariaSnapshot()).toBe(shown);

        writeFileSync(gate, "");
        await stopped.getByRole("button", { name: "Retry" }).click();
        await expect(
          tree.getByRole("treeitem", { level: 2, name: /^Flow \/wait/u }),
        ).toContainText("done");
      });
    } finally {
      platform.remove();
    }
  });

  test("invalid frames from the page are dropped, and the host keeps answering", async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      await replaceTheBlockingDialog(app);
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const firstPid = await hostPidOf(userData);
      await page.evaluate(() => {
        window.addEventListener("message", (event) => {
          if (event.ports[0]) {
            Reflect.set(globalThis, "capturedPort", event.ports[0]);
          }
        });
      });

      for (const [index, frame] of INVALID_FRAMES.entries()) {
        await requestPagePort(page);
        await postAfterwardAndAwaitAnswer(page, frame, `sentinel-${index}`);
      }

      expect(linesSaying(userData, "host reported a fatal error")).toEqual([]);
      expect(readyPids(userData)).toEqual([firstPid]);
      expect(
        readLog(logsOf(userData), "host.log").filter(
          (line) => line.msg === "rpc call failed",
        ).length,
      ).toBeGreaterThan(0);
      await page.reload();
      await expect(heading(page)).toBeVisible();
      expect(readyPids(userData)).toEqual([firstPid]);
    });
  });

  test("a rejection stops the running agents like any other crash", async () => {
    const userData = test.info().outputPath("user-data");
    const stateFile = test.info().outputPath("agents.jsonl");
    const trigger = test.info().outputPath("reject-now");
    const agent = {
      command: process.execPath,
      args: [fakeAgent, "agent", stateFile, "normal"],
      cwd: realpathSync(tmpdir()),
    };
    let pids: number[] = [];
    try {
      await withApp(
        userData,
        async (app) => {
          await app.firstWindow();
          const hostPid = await hostPidOf(userData);
          await expect
            .poll(() => reportedAgents(stateFile).length)
            .toBeGreaterThan(1);
          pids = reportedAgents(stateFile).map((entry) => entry.pid);
          const watchdog = requireWatchdog(hostPid);

          writeFileSync(trigger, "");

          await expect
            .poll(() => alive([hostPid, ...pids, watchdog]), {
              timeout: CRASH_TIMEOUT_MS * 2,
            })
            .toEqual([]);
        },
        {
          env: {
            VERDIKT_TEST_AGENTS: JSON.stringify([
              agent,
              { reject: REJECTION, when: trigger },
            ]),
          },
        },
      );
    } finally {
      hardKill([
        ...pids,
        ...reportedAgents(stateFile).map((entry) => entry.pid),
      ]);
    }
  });

  test("a rejection on every boot ends in the lost-host error, not in an endless loop", async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();

        const gaveUp = await waitForLine(logsOf(userData), {
          file: "main.log",
          match: (line) =>
            line.msg === "host keeps failing, giving up on restarting it",
        });

        expect(numberField(gaveUp, "attempt")).toBe(5);
        await expect(page.getByRole("alert")).toContainText(STOPPED_TEXT);
        expect(linesSaying(userData, "host spawned")).toHaveLength(5);
        expect(app.process().exitCode).toBeNull();
      },
      { env: { VERDIKT_TEST_AGENTS: JSON.stringify([{ reject: REJECTION }]) } },
    );
  });

  test(
    "a host back within the grace period shows no banner, and one killed under a request and away longer says it is reconnecting only after 2 s",
    { tag: TIMING_TAG },
    async () => {
      test.setTimeout(SLOW_TEST_MS);
      const userData = test.info().outputPath("user-data");
      await withApp(userData, async (app) => {
        const page = await app.firstWindow();
        await expect(heading(page)).toBeVisible();
        await page.goto(`${APP_URL}settings/agents`);
        const checkAgain = page.getByRole("button", { name: "Check again" });
        await expect(checkAgain).toBeEnabled();
        await recordReconnectingBanner(page);

        await killTheHostUntilItIsBack(userData);
        await expect(checkAgain).toBeEnabled();
        expect(await reconnectingBannerSince(page)).toBeNull();

        const pid = readyPids(userData).at(-1);
        if (pid === undefined) {
          throw new Error("no host is ready to kill");
        }
        process.kill(pid, "SIGSTOP");
        await checkAgain.click();
        await expect(checkAgain).toBeDisabled();
        await freezeTheNextHostAtSpawn(app);
        const killedAt = Date.now();
        process.kill(pid, "SIGKILL");
        try {
          await frozenHostPid(app);
          await expect(page.getByText("Reconnecting…")).toBeVisible({
            timeout: RECONNECTING_AFTER_MS + NO_ANSWER_AFTER_MS,
          });
          const since = await reconnectingBannerSince(page);
          expect(since).not.toBeNull();
          expect((since ?? 0) - killedAt).toBeGreaterThanOrEqual(
            RECONNECTING_AFTER_MS,
          );
        } finally {
          await resumeTheFrozenHost(app);
        }

        const frozen = await frozenHostPid(app);
        await expect(page.getByText("Reconnecting…")).toBeHidden();
        await expect.poll(() => readyPids(userData)).toContain(frozen);
        await checkAgain.click();
        await expect(
          page.getByText(/could not look for|Looking for/),
        ).toBeHidden();
        await expect(checkAgain).toBeEnabled();
      });
    },
  );

  test("a host given up on shows an accessible error whose Restart brings a new host to the page", async () => {
    test.setTimeout(SLOW_TEST_MS);
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await createTask(app, page, "Survive the host");
      await expect(taskShell(page)).toBeVisible();

      await loseTheHost(userData);

      const alert = page.getByRole("alert");
      await expect(alert).toContainText(STOPPED_TEXT);
      await expectUnderTheMainHeader(page, alert);
      await expect(taskShell(page)).toBeHidden();
      await waitForLine(logsOf(userData), {
        file: "main.log",
        match: (line) =>
          line.msg === "host keeps failing, giving up on restarting it",
      });
      await expectNoAccessibilityViolations(page, { electron: true });

      await alert.getByRole("button", { name: "Restart" }).click();

      await expect.poll(() => readyPids(userData)).toHaveLength(6);
      await expect(page.getByRole("alert")).toHaveCount(0);
      await expect(taskShell(page)).toBeVisible();
      await expect(page.getByText("Restarting…")).toBeHidden();
      expect(app.process().exitCode).toBeNull();
    });
  });

  test("a save refused while the host is lost says so in a toast beside the Restart banner of Settings, and the mode stays", async () => {
    test.setTimeout(SLOW_TEST_MS);
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await page.goto(`${APP_URL}settings/appearance`);
      const mode = page.getByRole("radiogroup", { name: "Mode" });
      await expect(mode.getByRole("radio", { name: "System" })).toBeChecked();

      await loseTheHost(userData);

      const alert = page.getByRole("alert");
      await expect(alert).toContainText(STOPPED_TEXT);
      await expect(
        alert.getByRole("button", { name: "Restart" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: "Appearance" }),
      ).toBeVisible();
      await expectAtTheTopOfSettings(page, alert);

      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await mode.getByRole("radio", { name: "Dark" }).click();

        const toast = page
          .getByRole("region", { name: "Notifications" })
          .getByRole("listitem")
          .filter({ hasText: NOT_SAVED_TEXT });
        await expect(toast).toBeVisible();
        await expect(
          toast.getByRole("button", { name: "Try again" }),
        ).toBeVisible();
        await expect(toast).toHaveCount(1);
        await expect(mode.getByRole("radio", { name: "System" })).toBeChecked();
        await expect(toast).toHaveCSS("opacity", "1");
        await expectNoAccessibilityViolations(page, { electron: true });
      }
      expect(app.process().exitCode).toBeNull();
    });
  });

  test("a call made after the host died, before the new port, gets the new host's answer", async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await installHostClientProbe(page, test.info().outputPath("probe"));
      const firstPid = await probedHostPid(page);
      const before = await probedReconnects(page);

      const call = callOnceThePortCloses(page, NO_ANSWER_AFTER_MS);
      process.kill(firstPid, "SIGKILL");
      const result = await call;

      expect(result).toMatchObject({ outcome: "answered" });
      expect(result).not.toMatchObject({ pid: firstPid });
      expect(await probedReconnects(page)).toBe(before + 1);
    });
  });

  test(
    "a host frozen before it is ready is killed at the deadline, and the next one serves the page",
    { tag: TIMING_TAG },
    async () => {
      test.setTimeout(SLOW_TEST_MS);
      const userData = test.info().outputPath("user-data");
      mkdirSync(userData, { recursive: true });
      const database = join(userData, "app.db");
      execFileSync("mkfifo", [database]);
      await withApp(
        userData,
        async (app) => {
          const page = await app.firstWindow();
          const spawned = await waitForLine(logsOf(userData), {
            file: "main.log",
            match: (line) => line.msg === "host spawned",
          });
          const frozenPid = requireNumberField(spawned, "pid");
          await expect.poll(() => alive([frozenPid])).toEqual([frozenPid]);
          await expect(heading(page)).toBeHidden();
          await new Promise((resolve) => setTimeout(resolve, 2000));
          rmSync(database);

          const timedOut = await waitForLine(logsOf(userData), {
            file: "main.log",
            match: (line) => line.msg === "host boot timed out",
            timeout: BOOT_DEADLINE_MS + CRASH_TIMEOUT_MS,
          });

          expect(numberField(timedOut, "pid")).toBe(frozenPid);
          await expect.poll(() => alive([frozenPid])).toEqual([]);
          await expect.poll(() => readyPids(userData)).toHaveLength(1);
          await expect(heading(page)).toBeVisible();
        },
        { env: { VERDIKT_HOST_BOOT_DEADLINE_MS: String(BOOT_DEADLINE_MS) } },
      );
    },
  );
});
