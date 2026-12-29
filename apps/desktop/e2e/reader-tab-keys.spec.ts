import { expect, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { countPageKeys, pageKeys, sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  expectRightPanelWidth,
  openAddFile,
  openFiles,
  reader,
  searchFiles,
  showView,
  tab,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";
import { taskShell } from "./script-tasks.js";
import { focusTerminal } from "./terminal-screen.js";

const NAMES = ["plan.md", "notes.md", "todo.md"];

const LAST_TAB = 8;

const READING = 620;

test.afterEach(() => {
  cleanCreatedTasks();
});

function tabNames(page: Page): Promise<string[]> {
  return openFiles(page).getByRole("tab").allTextContents();
}

async function expectShown(page: Page, name: string): Promise<void> {
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(reader(page, name)).toBeVisible();
}

async function openThreeTabs(page: Page): Promise<void> {
  const [first, ...others] = NAMES;
  if (first === undefined) return;
  await taskDocumentRow(page, first).getByRole("link").click();
  await expect(reader(page, first)).toBeVisible();
  for (const name of others) {
    const popover = await openAddFile(page);
    await popover
      .getByRole("list", { name: "Artifacts" })
      .getByRole("link", { name })
      .click();
    await expect(reader(page, name)).toBeVisible();
  }
}

test("the keyboard opens a file, goes from tab to tab, reopens the closed ones and turns a document to its source, the terminal focused or not", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1440, height: 900 });
      const { taskFolder } = await createTask(app, page, "Tabs by the keys");
      for (const name of NAMES) {
        writeTaskDocument(taskFolder, name, `# About ${name}\n\nSome text.\n`);
        await expect(taskDocumentRow(page, name)).toBeVisible();
      }

      await sendKeys(app, shortcut("open-file"));
      await expect(searchFiles(taskPanel(page))).toBeFocused();

      await openThreeTabs(page);
      await focusTerminal(page);
      await countPageKeys(page);

      await sendKeys(app, shortcut("next-tab"));
      await expectShown(page, "plan.md");
      await sendKeys(app, shortcut("previous-tab"));
      await expectShown(page, "todo.md");
      await sendKeys(app, shortcut("go-to-tab", 1));
      await expectShown(page, "notes.md");
      await sendKeys(app, shortcut("go-to-tab", LAST_TAB));
      await expectShown(page, "todo.md");
      await sendKeys(app, [...shortcut("next-tab"), ...shortcut("next-tab")]);
      await expectShown(page, "notes.md");
      await expect(
        taskShell(page).locator(".xterm-helper-textarea"),
      ).toBeFocused();
      expect(await pageKeys(page)).not.toContainEqual(
        expect.stringMatching(/ctrl\+(Tab|Digit)/u),
      );

      await sendKeys(app, shortcut("switch-view"));
      await expect(page).toHaveURL(/dv=source/u);
      await tab(page, "notes.md").click();
      await sendKeys(app, shortcut("close-tab"));
      await expect(tab(page, "notes.md")).toHaveCount(0);
      await expectShown(page, "todo.md");
      await sendKeys(app, shortcut("close-tab"));
      await expectShown(page, "plan.md");

      await sendKeys(app, shortcut("reopen-tab"));
      await expectShown(page, "todo.md");
      await sendKeys(app, shortcut("reopen-tab"));
      await expect(tab(page, "notes.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page).toHaveURL(/dv=source/u);
      expect(await tabNames(page)).toEqual(NAMES);

      await sendKeys(app, [
        ...shortcut("open-file"),
        ...["t", "o", "d", "o"].flatMap((keyCode) => [
          { type: "keyDown" as const, keyCode, modifiers: [] },
          { type: "char" as const, keyCode, modifiers: [] },
          { type: "keyUp" as const, keyCode, modifiers: [] },
        ]),
      ]);
      const popover = page.getByRole("dialog", { name: "Files of the task" });
      await expect(searchFiles(popover)).toHaveValue("todo");
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("each tab shortcut shows the right panel again once hidden", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1440, height: 900 });
      const { taskFolder } = await createTask(app, page, "Hidden tabs");
      for (const name of NAMES) {
        writeTaskDocument(taskFolder, name, `# About ${name}\n`);
        await expect(taskDocumentRow(page, name)).toBeVisible();
      }
      await openThreeTabs(page);

      for (const id of ["next-tab", "go-to-tab", "switch-view"] as const) {
        await sendKeys(app, shortcut("toggle-right-panel"));
        await expectRightPanelWidth(page, 0);
        await sendKeys(app, shortcut(id));
        await expectRightPanelWidth(page, READING);
      }

      await sendKeys(app, shortcut("toggle-right-panel"));
      await expectRightPanelWidth(page, 0);
      await sendKeys(app, shortcut("open-file"));
      await expect(
        searchFiles(page.getByRole("dialog", { name: "Files of the task" })),
      ).toBeFocused();
      await expectRightPanelWidth(page, READING);
    },
    { env: fakeClaude() },
  );
});

const READ_TO = 1500;

const LONG_TEXT = Array.from(
  { length: 120 },
  (_, n) =>
    `## Section ${String(n)}\n\n${"A sentence of it. ".repeat(1 + (n % 9) * 4)}\n`,
).join("\n");

function scrollTopOf(page: Page, name: string): Promise<number> {
  return reader(page, name).evaluate((element) => element.scrollTop);
}

test("a closed tab reopens where it was read, rendered or in source", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1440, height: 900 });
      const { taskFolder } = await createTask(app, page, "Where it was read");
      writeTaskDocument(taskFolder, "plan.md", `# The plan\n\n${LONG_TEXT}`);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();

      for (const name of ["plan.md", "plan.md, source"]) {
        await reader(page, name).evaluate((element, to) => {
          element.scrollTop = to;
        }, READ_TO);
        await expect.poll(() => scrollTopOf(page, name)).toBe(READ_TO);
        await tab(page, "plan.md").click();
        await sendKeys(app, shortcut("close-tab"));
        await expect(tab(page, "plan.md")).toHaveCount(0);
        await sendKeys(app, shortcut("reopen-tab"));
        await expect(reader(page, name)).toBeVisible();
        await expect.poll(() => scrollTopOf(page, name)).toBe(READ_TO);
        await showView(page, "Source");
      }
    },
    { env: fakeClaude() },
  );
});
