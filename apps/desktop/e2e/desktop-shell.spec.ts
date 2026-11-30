import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  test as base,
  type ElectronApplication,
  expect,
  type Page,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  installHostClientProbe,
  probedHostVersion,
} from "./host-client-probe.js";
import { appDir, TIMING_TAG, withApp } from "./launch-app.js";
import {
  type LogLine,
  numberField,
  readLog,
  requireNumberField,
  stringField,
  waitForLine,
} from "./log-files.js";
import { heading } from "./new-task-screen.js";
import { crashRenderer } from "./renderer-crash.js";

type Launched = {
  app: ElectronApplication;
  page: Page;
  logsDir: string;
};

type HostReady = { pid: number; bootMs: number };

const repoRoot = join(appDir, "..", "..");
const screenshotsDir = join(repoRoot, "tmp");
const BOOT_BUDGET_MS = Number(
  process.env.VERDIKT_APP_HOST_BOOT_BUDGET_MS ?? 400,
);
const test = base.extend<{ launched: Launched }>({
  // oxlint-disable-next-line eslint/no-empty-pattern -- Playwright reads a fixture's dependencies from its first parameter, which must be an object pattern
  launched: async ({}, use, testInfo) => {
    const userData = testInfo.outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await use({ app, page, logsDir: join(userData, "logs") });
    });
  },
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isMain(line: LogLine): boolean {
  return line.service === "main";
}

function isHostReady(line: LogLine): boolean {
  return isMain(line) && line.msg === "host ready";
}

function toHostReady(line: LogLine): HostReady {
  return {
    pid: requireNumberField(line, "pid"),
    bootMs: numberField(line, "bootMs") ?? 0,
  };
}

function hostReadyEvents(logsDir: string): HostReady[] {
  return readLog(logsDir, "main.log").filter(isHostReady).map(toHostReady);
}

async function latestHostPid(logsDir: string): Promise<number> {
  await waitForLine(logsDir, { file: "main.log", match: isHostReady });
  const ready = hostReadyEvents(logsDir).at(-1);
  if (ready === undefined) throw new Error(`no host ready in ${logsDir}`);
  return ready.pid;
}

function mainTiming(logsDir: string, label: string): number | null {
  const line = readLog(logsDir, "main.log").find(
    (candidate) => isMain(candidate) && candidate.timing === label,
  );
  return line ? numberField(line, "ms") : null;
}

function crashDumps(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(
    (file) => file.endsWith(".dmp"),
  );
}

async function settle(page: Page): Promise<void> {
  await page.mouse.move(640, 600);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

test.describe("desktop shell with apps/web", () => {
  test("keeps its database private", async ({ launched }) => {
    await latestHostPid(launched.logsDir);
    const database = join(dirname(launched.logsDir), "app.db");

    const modes = ["", "-wal", "-shm"].map(
      (suffix) => statSync(`${database}${suffix}`).mode % 0o1000,
    );

    expect(modes).toEqual([0o600, 0o600, 0o600]);
  });

  test("keeps its shown window off every screen", async ({ launched }) => {
    await expect
      .poll(() =>
        launched.app.evaluate(({ BrowserWindow, screen }) =>
          BrowserWindow.getAllWindows().map((browserWindow) => {
            const window = browserWindow.getBounds();
            return {
              visible: browserWindow.isVisible(),
              onScreen: screen.getAllDisplays().some(({ bounds }) => {
                const separated =
                  window.x + window.width <= bounds.x ||
                  bounds.x + bounds.width <= window.x ||
                  window.y + window.height <= bounds.y ||
                  bounds.y + bounds.height <= window.y;
                return !separated;
              }),
            };
          }),
        ),
      )
      .toEqual([{ visible: true, onScreen: false }]);
  });

  test(
    "shows the real host's answer in the web app",
    { tag: TIMING_TAG },
    async ({ launched }) => {
      const { app, page, logsDir } = launched;

      await expect(page).toHaveURL("verdikt-app://app/new-task");
      await expect(heading(page)).toBeVisible();
      const version = await app.evaluate(({ app: electronApp }) =>
        electronApp.getVersion(),
      );
      await installHostClientProbe(page, test.info().outputPath("probe"));
      expect(await probedHostVersion(page)).toBe(version);
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().map((browserWindow) =>
              browserWindow.isVisible(),
            ),
          ),
        )
        .toEqual([true]);

      const pid = await latestHostPid(logsDir);
      expect(pid).toBeGreaterThan(0);
      expect(pid).not.toBe(app.process().pid);
      expect(isAlive(pid)).toBe(true);
      const bootMs = hostReadyEvents(logsDir).at(-1)?.bootMs ?? 0;
      expect(bootMs).toBeGreaterThan(0);
      recordPerfFigure({
        name: "App launch: the host's boot (one launch)",
        value: bootMs,
        budget: BOOT_BUDGET_MS,
      });
      expect(bootMs).toBeLessThan(BOOT_BUDGET_MS);
      const starting = readLog(logsDir, "main.log").find(
        (line) => line.msg === "Verdikt starting",
      );
      expect(starting?.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(typeof starting?.dirty).toBe("boolean");
      expect(starting?.buildId).toMatch(/^[0-9a-f]{16}$/);

      mkdirSync(screenshotsDir, { recursive: true });
      await settle(page);
      await page.screenshot({
        path: join(screenshotsDir, "desktop-shell.png"),
      });

      const windowShownMs = mainTiming(logsDir, "window-shown");
      const ready = readLog(logsDir, "main.log").findLast(isHostReady);
      const spawnToReadyMs = ready
        ? numberField(ready, "spawnToReadyMs")
        : null;
      console.log(
        `measured: window-shown ${windowShownMs} ms after main start, host bootMs ${bootMs} ms, spawn-to-ready ${spawnToReadyMs} ms`,
      );
    },
  );

  test("the window meets WCAG 2.2 AA", async ({ launched }) => {
    const { page } = launched;
    await expect(heading(page)).toBeVisible();

    await expectNoAccessibilityViolations(page, { electron: true });
  });

  test("routes with the history API on the app protocol", async ({
    launched,
  }) => {
    const { page } = launched;
    await expect(heading(page)).toBeVisible();

    await page.evaluate(() => {
      history.pushState(null, "", "/missing");
    });
    await page.reload();
    await expect(page).toHaveURL("verdikt-app://app/missing");
    await expect(page.getByText("Page not found")).toBeVisible();
  });

  test("serves the app files with their type and the app headers", async ({
    launched,
  }) => {
    const { page } = launched;
    await expect(heading(page)).toBeVisible();

    const responses = await page.evaluate(async () => {
      const script = document.querySelector<HTMLScriptElement>("script[src]");
      const read = async (path: string) => {
        const response = await fetch(path);
        return {
          status: response.status,
          type: response.headers.get("content-type"),
          nosniff: response.headers.get("x-content-type-options"),
          cache: response.headers.get("cache-control"),
        };
      };
      return {
        page: await read("/"),
        script: await read(script?.src ?? ""),
        missing: (await fetch("/missing.js")).status,
        otherHost: await fetch("verdikt-app://other/index.html")
          .then((response) => response.status)
          .catch(() => 0),
      };
    });
    expect(responses.page).toEqual({
      status: 200,
      type: expect.stringContaining("text/html"),
      nosniff: "nosniff",
      cache: "no-cache",
    });
    expect(responses.script.status).toBe(200);
    expect(responses.script.type).toContain("javascript");
    expect(responses.missing).toBe(404);
    expect(responses.otherHost).not.toBe(200);
  });

  test("runs the renderer sandboxed and isolated", async ({ launched }) => {
    const { app, page } = launched;
    await expect(heading(page)).toBeVisible();

    const globals = await page.evaluate(() => ({
      require: typeof Reflect.get(window, "require"),
      process: typeof Reflect.get(window, "process"),
      bridge: typeof Reflect.get(window, "verdiktDesktop"),
    }));
    expect(globals).toEqual({
      require: "undefined",
      process: "undefined",
      bridge: "object",
    });

    const preferences = await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents;
      const prefs = (
        contents as unknown as
          | { getLastWebPreferences(): Electron.WebPreferences }
          | undefined
      )?.getLastWebPreferences();
      return {
        sandbox: prefs?.sandbox,
        contextIsolation: prefs?.contextIsolation,
        nodeIntegration: prefs?.nodeIntegration,
      };
    });
    expect(preferences).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    });

    const csp = await page.evaluate(async () => {
      const response = await fetch(location.href);
      return response.headers.get("content-security-policy");
    });
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
  });

  test("never lets the page compile WebAssembly", async ({ launched }) => {
    const { page } = launched;
    await expect(heading(page)).toBeVisible();

    const outcome = await page.evaluate(async () => {
      try {
        await WebAssembly.compile(
          new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
        );
        return { compiled: true, name: "", message: "" };
      } catch (error) {
        return {
          compiled: false,
          name: error instanceof Error ? error.name : "",
          message: error instanceof Error ? error.message : "",
        };
      }
    });
    expect(outcome.compiled).toBe(false);
    expect(outcome.name).toBe("CompileError");
    expect(outcome.message).toContain("script-src");
  });

  test("keeps external links out of the app window", async ({ launched }) => {
    const { app, page } = launched;
    await expect(heading(page)).toBeVisible();
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Reflect.set(globalThis, "verdiktOpened", opened);
      shell.openExternal = async (url: string) => {
        opened.push(url);
      };
    });
    const origin = await page.evaluate(() => location.origin);

    await page.evaluate(() => {
      window.open("https://example.com/new-window");
    });
    await page.evaluate(() => {
      location.href = "https://example.com/navigate";
    });

    await expect
      .poll(() =>
        app.evaluate(
          () => Reflect.get(globalThis, "verdiktOpened") as string[],
        ),
      )
      .toEqual([
        "https://example.com/new-window",
        "https://example.com/navigate",
      ]);
    expect(await page.evaluate(() => location.origin)).toBe(origin);
  });

  test("restarts the host after a crash", async ({ launched }) => {
    const { page, logsDir } = launched;
    await expect(heading(page)).toBeVisible();
    const firstPid = await latestHostPid(logsDir);
    expect(firstPid).toBeGreaterThan(0);

    process.kill(firstPid, "SIGKILL");

    const restarted = await waitForLine(logsDir, {
      file: "main.log",
      match: (line) => isHostReady(line) && toHostReady(line).pid !== firstPid,
      timeout: 20_000,
    });
    expect(isAlive(toHostReady(restarted).pid)).toBe(true);
    await expect(heading(page)).toBeVisible();
  });

  test("writes a crash dump when the renderer crashes", async ({
    launched,
  }) => {
    const { app, page } = launched;
    await expect(heading(page)).toBeVisible();
    const dumpsDir = await app.evaluate(({ app: electronApp }) =>
      electronApp.getPath("crashDumps"),
    );

    await crashRenderer(app);

    await expect
      .poll(() => crashDumps(dumpsDir).length, { timeout: 10_000 })
      .toBeGreaterThan(0);
  });

  test("stops the host on quit", async ({ launched }) => {
    const { app, page, logsDir } = launched;
    await expect(heading(page)).toBeVisible();
    const pid = await latestHostPid(logsDir);
    expect(isAlive(pid)).toBe(true);

    await app.close();

    await expect.poll(() => isAlive(pid)).toBe(false);
  });

  test("tags main and host lines with the same run", async ({ launched }) => {
    const { logsDir } = launched;
    await waitForLine(logsDir, { file: "main.log", match: isHostReady });
    const mainLine = await waitForLine(logsDir, {
      file: "main.log",
      match: isMain,
    });
    const hostLine = await waitForLine(logsDir, {
      file: "host.log",
      match: (line) => line.service === "host",
    });

    expect(mainLine.run).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(hostLine.run).toBe(mainLine.run);
    const runs = new Set(
      [...readLog(logsDir, "main.log"), ...readLog(logsDir, "host.log")].map(
        (line) => line.run,
      ),
    );
    expect([...runs]).toEqual([mainLine.run]);
  });

  test("writes a renderer console error to main.log", async ({ launched }) => {
    const { page, logsDir } = launched;
    await expect(heading(page)).toBeVisible();
    const marker = `e2e renderer error ${randomUUID()}`;

    await page.evaluate((text) => {
      console.error(text);
    }, marker);

    const line = await waitForLine(logsDir, {
      file: "main.log",
      match: (candidate) =>
        candidate.service === "renderer" &&
        (stringField(candidate, "msg")?.includes(marker) ?? false),
    });
    expect(line.level).toBe("error");
    expect(line.run).toBe(
      (await waitForLine(logsDir, { file: "main.log", match: isMain })).run,
    );
  });
});
