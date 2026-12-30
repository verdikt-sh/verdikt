import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { alive, reportedAgents } from "@repo/host/test/process-probe";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  cleanCreatedTasks,
  createTask,
  openTaskShell,
} from "./created-task.js";
import {
  type FakeClaudeMode,
  fakeShellEnv,
  installFakeClaude,
  laterWritten,
} from "./fake-claude.js";
import { PACKAGED_TAG, TIMING_TAG, withApp } from "./launch-app.js";
import { lastPid, pidsSaying } from "./log-files.js";
import { heading } from "./new-task-screen.js";
import { withPageAfterCrash } from "./renderer-crash.js";
import { taskShell } from "./script-tasks.js";
import {
  clickHoveredLink,
  hoverLink,
  linkCard,
  openedExternally,
  OPENING_MODIFIER,
  OTHER_MODIFIER,
  stubOpenExternal,
} from "./terminal-links.js";
import {
  closeTerminal,
  installTerminalProbe,
  openProbedTerminal,
  percentile99,
  screenEchoLatency,
} from "./terminal-probe.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const REAL_AGENT = process.env.VERDIKT_TEST_REAL_AGENT === "1";
const TERMINAL_LIMIT = 64;
const GONE_TIMEOUT_MS = 10_000;
const KEYSTROKES = 20;
const SCREEN_READER_QUIET_MS = 2100;
const WIDE = { width: 1200, height: 800 };
const NARROW = { width: 800, height: 500 };
const SIZE_LINE = /size:(\d+)x(\d+)/g;
const GRACE_MS = 10_000;
const WRITTEN_WHILE_AWAY_MS = 1500;
const BANNER = /fake claude echo/g;
const LINK_URL = "https://example.com/verdikt-link";
const LINK_TEXT = "open-the-link";
const LOOKALIKE_URL = "https://аpple.com/verdikt-idn";
const LOOKALIKE_HOST = "xn--pple-43d.com";
const PRINTED_LOOKALIKE_URL = /^https:\/\/аpple\.com\/verdikt-idn/;
const LOOKALIKE_WARNING =
  "This is the domain's real name: it is written with letters of another alphabet.";
const NOTHING_OPENED_MS = 500;
const LIGHT_CODE = "rgb(247, 247, 247)";
const DARK_CODE = "rgb(15, 15, 15)";

function agentState(): string {
  return test.info().outputPath("agents.ndjson");
}

function agentPid(): number {
  const reported = reportedAgents(agentState()).findLast(
    (entry) => entry.name === "pty",
  );
  if (reported === undefined) {
    throw new Error("the fake claude never reported its pid");
  }
  return reported.pid;
}

test.afterEach(() => {
  cleanCreatedTasks();
});

function fakeShell(mode: FakeClaudeMode): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(installFakeClaude(directory, agentState()), mode);
}

async function withFakeShell(
  mode: FakeClaudeMode,
  use: (
    app: ElectronApplication,
    page: Page,
    userData: string,
  ) => Promise<void>,
): Promise<void> {
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await use(app, page, userData);
    },
    { env: fakeShell(mode) },
  );
}

function openShellButton(page: Page): Locator {
  return page.getByRole("button", { name: "Open a shell" });
}

async function typeLine(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function lastSize(page: Page): Promise<[number, number] | null> {
  const text = (await terminalScreen(page).textContent()) ?? "";
  const last = [...text.matchAll(SIZE_LINE)].at(-1);
  return last ? [Number(last[1]), Number(last[2])] : null;
}

async function screenText(page: Page): Promise<string> {
  return (await terminalScreen(page).textContent()) ?? "";
}

async function setPageVisibility(
  page: Page,
  state: DocumentVisibilityState,
): Promise<void> {
  await page.evaluate((visibility) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

async function navigateWindow(
  app: ElectronApplication,
  url: string,
): Promise<string> {
  return app.evaluate(async ({ BrowserWindow }, address) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    const left = contents?.getURL() ?? "";
    await contents?.loadURL(address);
    return left;
  }, url);
}

async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    document.querySelector(".xterm-helper-textarea")?.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

async function pasteImage(page: Page, text = ""): Promise<void> {
  await page.evaluate((caption) => {
    const data = new DataTransfer();
    if (caption !== "") {
      data.setData("text/plain", caption);
    }
    data.items.add(
      new File([new Uint8Array([0])], "shot.png", { type: "image/png" }),
    );
    document.querySelector(".xterm-helper-textarea")?.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

function pasteDialog(page: Page): Locator {
  return page.getByRole("dialog", {
    name: "Paste text with control characters?",
  });
}

function screenRows(page: Page): Promise<number> {
  return terminalScreen(page).locator(":scope > div").count();
}

async function resizeWindow(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
}

async function emulatePixelRatio(page: Page, ratio: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 0,
    height: 0,
    deviceScaleFactor: ratio,
    mobile: false,
  });
  await expect
    .poll(() => page.evaluate(() => devicePixelRatio))
    .toBeCloseTo(ratio, 5);
  await page.evaluate(
    async () =>
      new Promise((painted) => {
        requestAnimationFrame(() => requestAnimationFrame(painted));
      }),
  );
}

async function cellSize(
  page: Page,
): Promise<{ width: number; height: number } | null> {
  const grid = await lastSize(page);
  if (grid === null) {
    return null;
  }
  return page.evaluate(([cols, rows]) => {
    const screen = document.querySelector<HTMLElement>(".xterm-screen");
    const { width, height } = screen?.getBoundingClientRect() ?? {
      width: 0,
      height: 0,
    };
    return { width: width / cols, height: height / rows };
  }, grid);
}

function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return root.scrollHeight - root.clientHeight;
  });
}

test.describe("the terminal on the page", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "a task's shell opens in its terminal, and what the user types reaches it",
    { tag: PACKAGED_TAG },
    async () => {
      await withFakeShell("echo", async (app, page) => {
        await openTaskShell(app, page);
        await expect(openShellButton(page)).toBeHidden();

        await typeLine(page, "hello");

        await expectTerminalText(page, "echo:hello");
      });
    },
  );

  test("fits the terminal to the window, and tells the PTY each new size", async () => {
    await withFakeShell("echo", async (app, page) => {
      await resizeWindow(app, WIDE);
      await openTaskShell(app, page);
      await typeLine(page, "size");
      await expect.poll(() => lastSize(page)).not.toBeNull();
      const wide = await lastSize(page);
      expect(wide?.[1]).toBe(await screenRows(page));

      await resizeWindow(app, NARROW);
      await expect
        .poll(async () => screenRows(page))
        .toBeLessThan(wide?.[1] ?? 0);
      await typeLine(page, "size");

      await expect
        .poll(async () => (await lastSize(page))?.[1])
        .toBe(await screenRows(page));
      const narrow = await lastSize(page);
      expect(narrow?.[0]).toBeLessThan(wide?.[0] ?? 0);
    });
  });

  test("fills the window without ever scrolling the page", async () => {
    await withFakeShell("echo", async (app, page) => {
      await resizeWindow(app, NARROW);
      expect(await pageOverflow(page)).toBe(0);

      await openTaskShell(app, page);
      await expect(terminalScreen(page)).toBeAttached();

      expect(await pageOverflow(page)).toBe(0);
      expect(
        await taskShell(page).evaluate((main) => ({
          bottom: Math.round(main.getBoundingClientRect().bottom),
          window: window.innerHeight,
        })),
      ).toEqual({ bottom: NARROW.height, window: NARROW.height });
    });
  });

  test("keeps its grid and its cell size when the window moves to a screen of another pixel ratio", async () => {
    await withFakeShell("echo", async (app, page) => {
      await resizeWindow(app, WIDE);
      await openTaskShell(app, page);
      await typeLine(page, "size");
      await expect.poll(() => lastSize(page)).not.toBeNull();
      const before = { grid: await lastSize(page), cell: await cellSize(page) };
      const native = Math.round(await page.evaluate(() => devicePixelRatio));

      await emulatePixelRatio(page, native === 1 ? 2 : 1);
      await typeLine(page, "size");
      await expect
        .poll(async () => [...(await screenText(page)).matchAll(SIZE_LINE)])
        .toHaveLength(2);

      expect(await cellSize(page)).toEqual(before.cell);
      expect(await lastSize(page)).toEqual(before.grid);
      expect(before.cell).toEqual({
        width: Math.round(before.cell?.width ?? 0),
        height: Math.round(before.cell?.height ?? 0),
      });
    });
  });

  test("gives the button back with the exit code once the program fails", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await typeLine(page, "fail-later 100");

      await expect(
        page.getByText("The shell exited with code 3."),
      ).toBeVisible();
      await expect(openShellButton(page)).toBeVisible();
      await expect(terminalScreen(page)).toHaveCount(0);
    });
  });

  test("gives the button back once the host dies under the terminal", async () => {
    await withFakeShell("echo", async (app, page, userData) => {
      await openTaskShell(app, page);
      const host = lastPid(userData, "host ready");

      process.kill(host, "SIGKILL");

      await expect(page.getByText("The terminal was lost.")).toBeVisible();
      await expect.poll(() => alive([host])).toEqual([]);
      await expect
        .poll(() => pidsSaying(userData, "host ready").length, {
          timeout: GONE_TIMEOUT_MS,
        })
        .toBe(2);
      await openShellButton(page).click();
      await expectTerminalText(page, "fake claude");
      await typeLine(page, "again");
      await expectTerminalText(page, "echo:again");
    });
  });

  test("says too many terminals are open when the host refuses one more", async () => {
    test.setTimeout(90_000);
    await withFakeShell("echo", async (app, page) => {
      await installTerminalProbe(page, test.info().outputPath("probe"));
      const terminalIds = await Promise.all(
        Array.from({ length: TERMINAL_LIMIT }, () => openProbedTerminal(page)),
      );

      await createTask(app, page, "One terminal too many");

      await expect(
        page.getByText("Too many terminals are open."),
      ).toBeVisible();
      await expect(openShellButton(page)).toBeEnabled();
      await Promise.all(
        terminalIds.map((terminalId) => closeTerminal(page, terminalId)),
      );
    });
  });

  test("comes back with its screen after a reload, and goes on echoing", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);
      await typeLine(page, "before");
      await expectTerminalText(page, "echo:before");
      const agent = agentPid();
      await typeLine(page, `later ${String(WRITTEN_WHILE_AWAY_MS)} away`);

      await page.reload();

      await expectTerminalText(page, "echo:before");
      await expectTerminalText(page, "later:away");
      await expect(openShellButton(page)).toBeHidden();
      expect((await screenText(page)).match(BANNER)).toHaveLength(1);
      await typeLine(page, "after");
      await expectTerminalText(page, "echo:after");
      expect(agentPid()).toBe(agent);
    });
  });

  test("opens a new shell without a word when the page comes back after the grace period", async () => {
    test.setTimeout(GRACE_MS * 6);
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);
      const agent = agentPid();

      const url = await navigateWindow(app, "about:blank");
      await expect
        .poll(() => alive([agent]), { timeout: GRACE_MS * 2 })
        .toEqual([]);
      await navigateWindow(app, url);

      await expectTerminalText(page, "fake claude");
      expect((await screenText(page)).match(BANNER)).toHaveLength(1);
      await expect.poll(() => agentPid()).not.toBe(agent);
      await expect(page.getByText("The terminal was lost.")).toHaveCount(0);
      await expect(openShellButton(page)).toHaveCount(0);
    });
  });

  test("comes back with its screen after the renderer crashes", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);
      await typeLine(page, "before");
      await expectTerminalText(page, "echo:before");
      const agent = agentPid();

      await withPageAfterCrash(app, async (reloaded) => {
        await expect(terminalScreen(reloaded)).toContainText("echo:before", {
          timeout: GRACE_MS,
        });
        await expect(terminalScreen(reloaded)).toHaveCount(1);
        await expect(openShellButton(reloaded)).toBeHidden();
        expect((await screenText(reloaded)).match(BANNER)).toHaveLength(1);
        await typeLine(reloaded, "after");
        await expectTerminalText(reloaded, "echo:after");
      });
      expect(alive([agent])).toEqual([agent]);
      expect(agentPid()).toBe(agent);
    });
  });

  test("stops drawing while the page is hidden, and shows what the program wrote meanwhile once it is back", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);
      await typeLine(page, "before");
      await expectTerminalText(page, "echo:before");
      await typeLine(page, `later ${String(WRITTEN_WHILE_AWAY_MS)} hidden`);

      await setPageVisibility(page, "hidden");
      await expect.poll(() => laterWritten(agentState())).toBe(true);
      await page.waitForTimeout(SCREEN_READER_QUIET_MS);
      expect(await screenText(page)).not.toContain("later:hidden");

      await setPageVisibility(page, "visible");

      await expectTerminalText(page, "later:hidden");
      await expectTerminalText(page, "echo:before");
      await typeLine(page, "after");
      await expectTerminalText(page, "echo:after");
    });
  });

  test("pastes one line straight to the program", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await paste(page, "pasted line");
      await page.keyboard.press("Enter");

      await expectTerminalText(page, "echo:pasted line");
    });
  });

  test("asks before pasting several lines the program did not ask to bracket, and pastes them on ⌘↵", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await paste(page, "first\nsecond\n");
      const dialog = pasteDialog(page);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel("Clipboard text")).toContainText(
        "firstLF",
      );
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expect(
        dialog.getByRole("button", { name: /^Paste anyway/u }),
      ).toBeVisible();
      await page.waitForTimeout(NOTHING_OPENED_MS);
      expect(await screenText(page)).not.toContain("echo:first");
      await page.keyboard.press("ControlOrMeta+Enter");

      await expect(dialog).toBeHidden();
      await expectTerminalText(page, "echo:first");
      await expectTerminalText(page, "echo:second");
      await expect(
        taskShell(page).locator(".xterm-helper-textarea"),
      ).toBeFocused();
    });
  });

  test("asks before pasting a lone escape, and pastes it made visible", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await paste(page, "ls \u001B[31mred");
      const dialog = pasteDialog(page);
      await expect(dialog).toContainText("1 character you cannot see");
      await dialog.getByRole("button", { name: /^Paste anyway/u }).click();
      await expect(dialog).toBeHidden();
      await expect(
        taskShell(page).locator(".xterm-helper-textarea"),
      ).toBeFocused();
      await page.keyboard.press("Enter");

      await expectTerminalText(page, "echo:ls ␛[31mred");
    });
  });

  test("pastes several lines without asking once the program asked for bracketed paste", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);
      await typeLine(page, "bracketed");
      await expectTerminalText(page, "bracketed:on");

      await paste(page, "first\nsecond");
      await page.waitForTimeout(NOTHING_OPENED_MS);
      await expect(pasteDialog(page)).toBeHidden();
      await page.keyboard.press("Enter");

      await expectTerminalText(page, "echo:first");
      await expectTerminalText(page, "echo:second");
    });
  });

  test("pastes the text of a clipboard that also holds an image, not Ctrl+V", async () => {
    await withFakeShell("bytes", async (app, page) => {
      await openTaskShell(app, page);

      await pasteImage(page, "caption");

      await expectTerminalText(
        page,
        `bytes:${Buffer.from("caption").toString("hex")}`,
      );
      expect(await screenText(page)).not.toContain("bytes:16");
    });
  });

  test("sends Ctrl+V to the program for a paste that holds only an image", async () => {
    await withFakeShell("bytes", async (app, page) => {
      await openTaskShell(app, page);

      await pasteImage(page);

      await expectTerminalText(page, "bytes:16");
    });
  });

  test("drops a multi-line paste the user cancels", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await paste(page, "first\nsecond\n");
      const dialog = pasteDialog(page);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(
        taskShell(page).locator(".xterm-helper-textarea"),
      ).toBeFocused();
      await typeLine(page, "after");

      await expectTerminalText(page, "echo:after");
      expect(await screenText(page)).not.toContain("echo:first");
    });
  });

  test("shows the card of a link the program marks, and opens it in the browser on a ⌘-click only, not on a Control-click", async () => {
    await withFakeShell("echo", async (app, page) => {
      await stubOpenExternal(app);
      await openTaskShell(app, page);
      await typeLine(page, `link ${LINK_URL}`);
      await expectTerminalText(page, LINK_TEXT);

      await hoverLink(page, LINK_TEXT);
      await expect(linkCard(page)).toContainText(LINK_URL);
      await expect(linkCard(page)).toContainText("opens it in your browser");
      await clickHoveredLink(page);
      await page.waitForTimeout(NOTHING_OPENED_MS);
      expect(await openedExternally(app)).toEqual([]);

      await clickHoveredLink(page, OPENING_MODIFIER);

      await expect.poll(() => openedExternally(app)).toEqual([LINK_URL]);
      await page.waitForTimeout(NOTHING_OPENED_MS);
      expect(await openedExternally(app)).toEqual([LINK_URL]);

      await clickHoveredLink(page, OTHER_MODIFIER);

      await page.waitForTimeout(NOTHING_OPENED_MS);
      expect(await openedExternally(app)).toEqual([LINK_URL]);
    });
  });

  test("shows a plain web address whose domain is written in another alphabet by its ASCII name, with a warning, and opens that name", async () => {
    await withFakeShell("echo", async (app, page) => {
      await stubOpenExternal(app);
      await openTaskShell(app, page);
      await paste(page, `plain ${LOOKALIKE_URL}`);
      await page.keyboard.press("Enter");
      await expectTerminalText(page, LOOKALIKE_URL);

      await hoverLink(page, PRINTED_LOOKALIKE_URL);
      await expect(linkCard(page)).toContainText(
        `https://${LOOKALIKE_HOST}/verdikt-idn`,
      );
      await expect(linkCard(page)).toContainText(LOOKALIKE_WARNING);
      await clickHoveredLink(page, OPENING_MODIFIER);

      await expect
        .poll(() => openedExternally(app))
        .toEqual([`https://${LOOKALIKE_HOST}/verdikt-idn`]);
    });
  });

  test("paints the terminal in the code colours of the page, and follows a switch to dark", async () => {
    await withFakeShell("echo", async (app, page) => {
      await page.emulateMedia({ colorScheme: "light" });
      await openTaskShell(app, page);
      const background = taskShell(page).locator(".xterm-scrollable-element");

      const root = page.locator("html");
      await expect(root).not.toHaveClass(/\bdark\b/);
      await expect(background).toHaveCSS("background-color", LIGHT_CODE);

      await page.emulateMedia({ colorScheme: "dark" });

      await expect(root).toHaveClass(/\bdark\b/);
      await expect(background).toHaveCSS("background-color", DARK_CODE);
    });
  });

  test("meets WCAG 2.2 AA on the open terminal", async () => {
    await withFakeShell("echo", async (app, page) => {
      await openTaskShell(app, page);

      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });

  test(
    "echoes a keystroke on the screen, its p99 recorded",
    { tag: TIMING_TAG },
    async () => {
      test.setTimeout(90_000);
      await withFakeShell("echo", async (app, page) => {
        await openTaskShell(app, page);
        await installTerminalProbe(page, test.info().outputPath("probe"));
        const latencies: number[] = [];

        for (let index = 0; index < KEYSTROKES; index += 1) {
          await page.waitForTimeout(SCREEN_READER_QUIET_MS);
          latencies.push(await screenEchoLatency(page, "x"));
        }

        const p99 = percentile99(latencies);
        process.stdout.write(
          `screen echo p99 ${p99.toFixed(1)} ms over ${String(KEYSTROKES)} keystrokes\n`,
        );
        recordPerfFigure({
          name: "Terminal view: a keystroke's echo on the screen (p99)",
          value: p99,
        });
        expect(p99).toBeGreaterThan(0);
        expect(p99).toBeLessThan(Number.POSITIVE_INFINITY);
      });
    },
  );
});
