import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { SHORTCUT_RECORDING_MESSAGE } from "@repo/sdk/electron-bridge";

import { cleanCreatedTasks, goBackTo, openTaskShell } from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import {
  chord,
  countPageKeys,
  type KeyEvent,
  type Modifier,
  pageKeys,
  sendKeys,
  shortcut,
} from "./key-events.js";
import { LINUX_TAG, MACOS_TAG, withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import {
  htmlFrame,
  tab,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import { taskShell } from "./script-tasks.js";

const ON_MAC = process.platform === "darwin";
const MAIN: Modifier[] = ON_MAC ? ["meta"] : ["control", "shift"];
const ESCAPE = chord("Escape", []);
const CONTROL_MINUS = chord("-", ["control"]);
const CONTROL_SHIFT_MINUS = chord("_", ["control", "shift"]);
const SHORTCUTS_PAGE = /\/settings\/shortcuts$/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

function letter(key: string): KeyEvent[] {
  return chord(ON_MAC ? key : key.toUpperCase(), MAIN);
}

function keys(key: string): string {
  return ON_MAC ? `⌘${key}` : `CtrlShift${key}`;
}

function held(events: KeyEvent[]): KeyEvent[] {
  return events.flatMap((event) =>
    event.type === "keyDown"
      ? [event, { ...event, modifiers: [...event.modifiers, "isautorepeat"] }]
      : [event],
  );
}

function shortcutOf(page: Page, label: string) {
  return page.getByRole("button", { name: `Change the shortcut of ${label}` });
}

function fakeShell(): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(
    installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
    "echo",
  );
}

function commandMenu(page: Page) {
  return page.getByRole("dialog", { name: "Command menu" });
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  return page;
}

async function openShortcuts(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await sendKeys(app, shortcut("settings"));
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Shortcuts" })
    .click();
  await expect(shortcutOf(page, "Command menu")).toBeVisible();
}

async function clickRow(page: Page, label: string): Promise<void> {
  const row = page
    .getByRole("listitem")
    .filter({ has: shortcutOf(page, label) });
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  if (box === null) throw new Error(`no row for ${label}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function startRecording(
  app: ElectronApplication,
  page: Page,
  label: string,
): Promise<void> {
  const heard = await app.evaluateHandle(({ ipcMain }, channel) => {
    const recording = new Promise<void>((resolve) => {
      const onRecording = (_event: unknown, started: unknown): void => {
        if (started === true) {
          ipcMain.off(channel, onRecording);
          resolve();
        }
      };
      ipcMain.on(channel, onRecording);
    });
    return { recording };
  }, SHORTCUT_RECORDING_MESSAGE);
  await clickRow(page, label);
  await expect(shortcutOf(page, label)).toHaveText("Press keys…");
  await heard.evaluate(({ recording }) => recording);
}

function closeWindowAccelerator(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu()?.items ?? [];
    const close = items
      .flatMap((item) => item.submenu?.items ?? [])
      .find((item) => item.role === "close");
    return String(close?.accelerator ?? null);
  });
}

test(
  "a recorded shortcut acts everywhere at once, the terminal included, and is still there after a restart",
  { tag: LINUX_TAG },
  async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await openApp(app);
        await openTaskShell(app, page);
        const work = page.url();
        await openShortcuts(app, page);

        await startRecording(app, page, "Command menu");
        await sendKeys(app, letter("j"));
        await expect(shortcutOf(page, "Command menu")).toHaveText(keys("J"));

        await sendKeys(app, shortcut("command-menu"));
        await expect(commandMenu(page)).toHaveCount(0);
        await sendKeys(app, letter("j"));
        await expect(commandMenu(page)).toBeVisible();
        await sendKeys(app, letter("j"));
        await expect(commandMenu(page)).toHaveCount(0);

        await goBackTo(page, work);
        const terminal = taskShell(page).locator(".xterm-helper-textarea");
        await expect(terminal).toBeAttached();
        await terminal.focus();
        await countPageKeys(page);
        await sendKeys(app, letter("j"));
        await expect(commandMenu(page)).toBeVisible();
        expect(await pageKeys(page)).not.toContainEqual(
          expect.stringContaining("KeyJ"),
        );
      },
      { env: fakeShell() },
    );

    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await expect(page.locator("#sidebar")).toBeVisible();
      await openShortcuts(app, page);
      await expect(shortcutOf(page, "Command menu")).toHaveText(keys("J"));
      await sendKeys(app, letter("j"));
      await expect(commandMenu(page)).toBeVisible();
    });
  },
);

test(
  "a ⌃ chord the user chose acts with the terminal or an HTML document focused, and neither sees it",
  { tag: MACOS_TAG },
  async () => {
    test.skip(!ON_MAC, "on Linux ⌃ is already the main modifier");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app);
        const { taskFolder } = await openTaskShell(app, page);
        writeTaskDocument(taskFolder, "report.html", "<h1>The report</h1>");
        const work = page.url();
        await openShortcuts(app, page);
        await startRecording(app, page, "Show or hide the sidebar");
        await sendKeys(app, CONTROL_MINUS);
        await expect(shortcutOf(page, "Show or hide the sidebar")).toHaveText(
          "⌃-",
        );
        await startRecording(app, page, "Command menu");
        await sendKeys(app, CONTROL_SHIFT_MINUS);
        await expect(shortcutOf(page, "Command menu")).toHaveText("⌃⇧-");
        await goBackTo(page, work);
        const sidebar = page.locator("#sidebar");
        const width = () =>
          sidebar.evaluate((element) => element.getBoundingClientRect().width);
        const bothAct = async () => {
          await countPageKeys(page);
          await sendKeys(app, CONTROL_MINUS);
          await expect.poll(width).toBe(0);
          await sendKeys(app, CONTROL_MINUS);
          await expect.poll(width).toBeGreaterThan(0);
          await sendKeys(app, CONTROL_SHIFT_MINUS);
          await expect(commandMenu(page)).toBeVisible();
          await sendKeys(app, CONTROL_SHIFT_MINUS);
          await expect(commandMenu(page)).toHaveCount(0);
          expect(await pageKeys(page)).not.toContainEqual(
            expect.stringContaining("Minus"),
          );
        };

        const terminal = taskShell(page).locator(".xterm-helper-textarea");
        await terminal.focus();
        await bothAct();

        await taskDocumentRow(page, "report.html").getByRole("link").click();
        await htmlFrame(page, "report.html")
          .getByRole("heading", { name: "The report" })
          .click();
        await expect(page.locator("iframe")).toBeFocused();
        await bothAct();
      },
      { env: fakeShell() },
    );
  },
);

test(
  "while a shortcut is recorded no key reaches a command, the page or Settings, and a held Esc only cancels",
  { tag: LINUX_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openShortcuts(app, page);
      await countPageKeys(page);

      await startRecording(app, page, "Back");
      await sendKeys(app, shortcut("command-menu"));
      await expect(page.getByText("Used by “Command menu”")).toBeVisible();
      await sendKeys(app, shortcut("go-to-task"));
      await expect(
        page.getByText("Reserved for “Go to task 1 to 9”"),
      ).toBeVisible();
      await sendKeys(app, chord("a", []));
      await expect(
        page.getByText(ON_MAC ? "Add ⌘ or ⌃" : "Add Ctrl", { exact: true }),
      ).toBeVisible();
      await sendKeys(app, held(ESCAPE));

      await expect(shortcutOf(page, "Back")).not.toHaveText("Press keys…");
      await expect(commandMenu(page)).toHaveCount(0);
      await expect(page).toHaveURL(SHORTCUTS_PAGE);
      expect(await pageKeys(page)).toEqual([]);

      await sendKeys(app, ESCAPE);
      await expect(page).not.toHaveURL(SHORTCUTS_PAGE);
    });
  },
);

test(
  "a chord in use moves on Enter, the other command stays in the command menu, and resets never share a chord",
  { tag: LINUX_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openShortcuts(app, page);
      const sidebar = shortcutOf(page, "Show or hide the sidebar");

      await startRecording(app, page, "Back");
      await sendKeys(app, [
        ...shortcut("toggle-sidebar"),
        ...chord("Enter", []),
      ]);
      await expect(shortcutOf(page, "Back")).toHaveText(keys("B"));
      await expect(sidebar).toHaveText("Not set");

      await sendKeys(app, shortcut("command-menu"));
      await commandMenu(page).getByRole("combobox").fill("hide the sidebar");
      await expect(
        commandMenu(page).getByRole("option", {
          name: "Show or hide the sidebar",
        }),
      ).toBeVisible();
      await sendKeys(app, ESCAPE);
      await expect(commandMenu(page)).toHaveCount(0);

      await page
        .getByRole("button", { name: "Reset Show or hide the sidebar" })
        .click();
      await expect(page.getByText("Used by “Back”")).toBeVisible();
      await page.getByRole("button", { name: "Replace" }).click();
      await expect(sidebar).toHaveText(keys("B"));
      await expect(shortcutOf(page, "Back")).toHaveText("Not set");

      await page.getByRole("button", { name: "Reset all" }).click();
      await expect(shortcutOf(page, "Back")).not.toHaveText("Not set");
      await sendKeys(app, shortcut("back"));
      await expect(page).not.toHaveURL(SHORTCUTS_PAGE);
    });
  },
);

test(
  "a command without a shortcut runs from the command menu",
  { tag: LINUX_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openShortcuts(app, page);
      await startRecording(app, page, "Show or hide the sidebar");
      await sendKeys(app, chord("Backspace", []));
      await expect(shortcutOf(page, "Show or hide the sidebar")).toHaveText(
        "Not set",
      );
      await sendKeys(app, ESCAPE);
      await expect(heading(page)).toBeVisible();
      const sidebar = page.locator("#sidebar");
      const width = () =>
        sidebar.evaluate((element) => element.getBoundingClientRect().width);
      await expect.poll(width).toBeGreaterThan(0);

      await sendKeys(app, shortcut("command-menu"));
      await commandMenu(page).getByRole("combobox").fill("hide the sidebar");
      await commandMenu(page)
        .getByRole("option", { name: "Show or hide the sidebar" })
        .click();

      await expect.poll(width).toBe(0);
    });
  },
);

test(
  "Close the tab without a shortcut closes it from the command menu opened in the terminal",
  { tag: LINUX_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app);
        const { taskFolder } = await openTaskShell(app, page);
        writeTaskDocument(taskFolder, "plan.md", "# The plan\n");
        await taskDocumentRow(page, "plan.md").getByRole("link").click();
        await expect(tab(page, "plan.md")).toBeVisible();
        const work = page.url();
        await openShortcuts(app, page);
        await startRecording(app, page, "Close the tab");
        await sendKeys(app, chord("Backspace", []));
        await expect(shortcutOf(page, "Close the tab")).toHaveText("Not set");
        await goBackTo(page, work);
        await expect(tab(page, "plan.md")).toBeVisible();
        const terminal = taskShell(page).locator(".xterm-helper-textarea");
        await terminal.focus();

        await sendKeys(app, shortcut("command-menu"));
        await commandMenu(page).getByRole("combobox").fill("close the tab");
        await commandMenu(page)
          .getByRole("option", { name: "Close the tab" })
          .click();

        await expect(tab(page, "plan.md")).toHaveCount(0);
        await expect(terminal).toBeFocused();
      },
      { env: fakeShell() },
    );
  },
);

test(
  "the recording ends when the window loses the focus and when the page reloads",
  { tag: LINUX_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openShortcuts(app, page);

      await startRecording(app, page, "Back");
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.webContents.emit("blur");
      });
      await expect(shortcutOf(page, "Back")).not.toHaveText("Press keys…");
      await sendKeys(app, shortcut("command-menu"));
      await expect(commandMenu(page)).toBeVisible();
      await sendKeys(app, shortcut("command-menu"));

      await startRecording(app, page, "Back");
      await page.reload();
      await expect(shortcutOf(page, "Back")).toBeVisible();
      await sendKeys(app, shortcut("command-menu"));
      await expect(commandMenu(page)).toBeVisible();
    });
  },
);

test(
  "Close Window takes ⌘W back once Close the tab leaves it",
  { tag: MACOS_TAG },
  async () => {
    test.skip(!ON_MAC, "macOS alone moves Close Window");
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      expect(await closeWindowAccelerator(app)).toBe("Shift+Command+W");
      await openShortcuts(app, page);

      await startRecording(app, page, "Close the tab");
      await sendKeys(app, chord("Backspace", []));

      await expect
        .poll(() => closeWindowAccelerator(app))
        .not.toBe("Shift+Command+W");
      await page.getByRole("button", { name: "Reset all" }).click();
      await expect
        .poll(() => closeWindowAccelerator(app))
        .toBe("Shift+Command+W");
    });
  },
);
