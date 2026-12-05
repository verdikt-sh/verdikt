import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import { prompt } from "./new-task-screen.js";
import type { ScriptRepo } from "./script-tasks.js";
import { tokenColor } from "./server-screen.js";
import {
  resumeButton,
  sessionFailedBar,
  sessionOffBar,
  sessionRow,
  sessionTerminal,
} from "./session-screen.js";
import {
  askToQuit,
  comeBackToTheApp,
  glyphOf,
  headerGlyph,
  quitDialog,
  showTaskView,
  startHookedSession,
  taskRow,
  typeHook,
} from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const TITLE = "Fix the login";
const HALF_PIXEL = 0.5;
const SMALLEST_WINDOW = { width: 720, height: 560 };
const LARGE_WINDOW = { width: 1440, height: 900 };
const FULL_SCREEN = { command: "lines 200", lastLine: "line 000200" };
const TASK_OFF = /This task is off\. Its worktree and branch are kept\./u;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function paintedAs(page: Page, colour: string): Promise<string> {
  return page.evaluate((painted) => {
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (context === null) {
      throw new Error("no 2d context to paint the colour");
    }
    context.fillStyle = painted;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
  }, colour);
}

async function boxOf(
  place: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await place.boundingBox();
  if (box === null) {
    throw new Error("the element has no box");
  }
  return box;
}

test("the session screen sets its terminal on the page, its glyph 8 px after its title, and the task's title and the Quit rows on a 1.4 line", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));

    const terminal = sessionTerminal(page);
    const pageGround = await tokenColor(page, "var(--background)");
    await expect(terminal).toHaveCSS("background-color", pageGround);
    await expect(terminal).toHaveCSS("padding", "12px 16px");
    await expect(terminal.locator(".xterm-scrollable-element")).toHaveCSS(
      "background-color",
      await paintedAs(page, pageGround),
    );

    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await expect(headerGlyph(page)).toHaveAccessibleName("Working");
    const title = await boxOf(
      page.getByRole("banner").getByRole("heading", { level: 1 }),
    );
    const glyph = await boxOf(headerGlyph(page));
    expect(Math.abs(glyph.x - (title.x + title.width) - 8)).toBeLessThanOrEqual(
      HALF_PIXEL,
    );

    await expect(taskRow(page, TITLE)).toHaveCSS("line-height", "18.2px");

    await askToQuit(app);
    const dialog = quitDialog(page);
    await expect(dialog.getByRole("listitem")).toHaveCSS(
      "line-height",
      "18.2px",
    );
    await dialog.getByRole("button", { name: "Keep working" }).click();
    await expect(dialog).toHaveCount(0);
    await terminal.locator(".xterm").click();
    await typeHook(page, "Stop");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
  });
});

test("New session centres its composer in the space right of the sidebar", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));

    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: "New session" })
      .click();
    await expect(prompt(page)).toBeFocused();

    const banner = await boxOf(page.getByRole("banner"));
    const composer = await boxOf(prompt(page));
    const heading = await boxOf(
      page.getByRole("heading", { level: 1, name: "New session" }).last(),
    );
    const middle = banner.x + banner.width / 2;
    expect(
      Math.abs(composer.x + composer.width / 2 - middle),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(heading.x + heading.width / 2 - middle),
    ).toBeLessThanOrEqual(1);
  });
});

test("a reload of the page brings back the session's own claude, still running, rather than starting another", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, TITLE));
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    const claude = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    expect(claude).toHaveLength(1);

    await page.reload();

    await expectTerminalText(page, "hooked:UserPromptSubmit:200");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Working",
    );
    await comeBackToTheApp(page);
    await sessionTerminal(page).locator(".xterm").click();
    await typeHook(page, "Stop");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    expect(alive(claude)).toEqual(claude);
    expect(reportedArgv(fakeClaudeState())).toHaveLength(1);
  });
});

async function resizeWindow(
  app: ElectronApplication,
  size: typeof SMALLEST_WINDOW,
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(width, height);
  }, size);
  const page = await app.firstWindow();
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(size.width);
}

type LastScreen = { bar: Locator; written: number | "to its last row" };

async function writtenHeight(page: Page): Promise<number> {
  const screenBox = await boxOf(sessionTerminal(page).locator(".xterm-screen"));
  const lastWritten = await terminalScreen(page).evaluate((tree) =>
    Math.max(
      ...[...tree.querySelectorAll('[role="listitem"]')]
        .filter((row) => (row.textContent ?? "").trim() !== "")
        .map((row) => row.getBoundingClientRect().bottom),
    ),
  );
  return lastWritten - screenBox.y;
}

async function shownPart(
  place: Locator,
): Promise<{ top: number; bottom: number }> {
  return place.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const shown = { top: box.top, bottom: box.bottom };
    for (
      let around = element.parentElement;
      around !== null;
      around = around.parentElement
    ) {
      if (getComputedStyle(around).overflowY !== "visible") {
        const clip = around.getBoundingClientRect();
        shown.top = Math.max(shown.top, clip.top);
        shown.bottom = Math.min(shown.bottom, clip.bottom);
      }
    }
    return shown;
  });
}

async function expectWrittenLinesAboveTheBar(
  page: Page,
  { bar, written }: LastScreen,
): Promise<void> {
  await expect(bar).toBeVisible();
  const lastScreen = page
    .getByRole("region", { name: "Session" })
    .locator(".xterm-screen");
  await expect(lastScreen).toBeVisible();
  const screenBox = await boxOf(lastScreen);
  const barBox = await boxOf(bar);
  const shown = await shownPart(lastScreen);
  expect(shown.bottom).toBeLessThanOrEqual(barBox.y + HALF_PIXEL);
  if (written === "to its last row") {
    expect(shown.bottom).toBeGreaterThanOrEqual(
      screenBox.y + screenBox.height - HALF_PIXEL,
    );
  } else {
    expect(written).toBeGreaterThan(0);
    expect(shown.top).toBeLessThanOrEqual(screenBox.y + HALF_PIXEL);
    expect(shown.bottom).toBeGreaterThanOrEqual(
      screenBox.y + written - HALF_PIXEL,
    );
  }
  const sentence = bar.locator("p");
  expect(
    await sentence.evaluate(
      (text) =>
        text.scrollWidth <= text.clientWidth &&
        text.scrollHeight <= text.clientHeight,
    ),
  ).toBe(true);
  const sentenceBox = await boxOf(sentence);
  expect(sentenceBox.y).toBeGreaterThanOrEqual(barBox.y);
  expect(sentenceBox.y + sentenceBox.height).toBeLessThanOrEqual(
    barBox.y + barBox.height,
  );
}

test("the Resume bar and the bar of a session that failed sit under the last screen and leave what it wrote in view, the first lines of a short screen as the last lines of a full one, with their whole sentence at the smallest window as at a large one", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await resizeWindow(app, LARGE_WINDOW);
    scratch.push(await startHookedSession(app, page, TITLE));
    await expectTerminalText(page, "fake claude");
    const short = await writtenHeight(page);
    const claude = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    await showTaskView(page, TITLE);
    await page.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect.poll(() => alive(claude)).toEqual([]);
    await page.goBack();

    const off = { bar: sessionOffBar(page, TASK_OFF), written: short };
    await expectWrittenLinesAboveTheBar(page, off);
    await resizeWindow(app, SMALLEST_WINDOW);
    await expectWrittenLinesAboveTheBar(page, off);

    await resizeWindow(app, LARGE_WINDOW);
    await resumeButton(page).click();
    await expect(sessionOffBar(page, TASK_OFF)).toHaveCount(0);
    await expect(
      sessionTerminal(page).locator(".xterm-helper-textarea"),
    ).toBeFocused();
    await page.keyboard.type(FULL_SCREEN.command);
    await page.keyboard.press("Enter");
    await expectTerminalText(page, FULL_SCREEN.lastLine);
    await page.keyboard.type("fail-later 0");
    await page.keyboard.press("Enter");

    const failed = {
      bar: sessionFailedBar(page),
      written: "to its last row",
    } as const;
    await expectWrittenLinesAboveTheBar(page, failed);
    await resizeWindow(app, SMALLEST_WINDOW);
    await expectWrittenLinesAboveTheBar(page, failed);
  });
});
