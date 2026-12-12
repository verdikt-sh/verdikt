import { basename } from "node:path";

import {
  type ElectronApplication,
  expect,
  type FrameLocator,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  foundFiles,
  fullPageButton,
  htmlFrame,
  openAddFile,
  searchFiles,
  reader,
  reloadWithTab,
  showView,
  tab,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
  writeWorktreeFile,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };
const FIND = shortcut("find");

test.afterEach(() => {
  cleanCreatedTasks();
});

function research(): string {
  const text: string[] = ["# Research: rate limiting", ""];
  for (let index = 1; index <= 300; index += 1) {
    text.push(
      index % 100 === 0
        ? `Paragraph ${index} says idempotency twice: idempotency.`
        : `Paragraph ${index} reads the router and every handler.`,
      "",
    );
  }
  return text.join("\n");
}

const REPORT = [
  "<!doctype html><html><body>",
  "<h1>Redis vs memory</h1><p>Use <b>Re</b>dis for the shared limit.</p>",
  "<div style='height:2500px'></div><p>redis again, far below.</p>",
  "</body></html>",
].join("\n");

function bar(page: Page) {
  return taskPanel(page).getByRole("search");
}

function field(page: Page) {
  return bar(page).getByRole("textbox", { name: "Find in document" });
}

async function openFind(app: ElectronApplication, page: Page): Promise<void> {
  await expect(async () => {
    await sendKeys(app, FIND);
    await expect(field(page)).toBeFocused({ timeout: 1000 });
  }).toPass();
}

async function openFile(page: Page, name: string): Promise<void> {
  await taskDocumentRow(page, name).getByRole("link").click();
}

function highlighted(scope: Page | FrameLocator, name: string) {
  return scope
    .locator("body")
    .evaluate((_, highlight) => CSS.highlights.get(highlight)?.size ?? 0, name);
}

test("⌘F finds in the rendered .md, counts what is off screen, steps, wraps, and closes on Esc from the field or the text without leaving the full page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Find in a doc");
      writeTaskDocument(taskFolder, "research.md", research());
      await openFile(page, "research.md");
      await expect(reader(page, "research.md")).toBeVisible();
      await fullPageButton(page).click();

      await openFind(app, page);
      await field(page).fill("idempotency");

      await expect(bar(page)).toContainText("1 of 6");
      await expect.poll(() => highlighted(page, "reader-find-current")).toBe(1);
      await field(page).press("Enter");
      await expect(bar(page)).toContainText("2 of 6");
      await field(page).press("Shift+Enter");
      await field(page).press("Shift+Enter");
      await expect(bar(page)).toContainText("6 of 6");
      await field(page).press("Enter");
      await expect(bar(page)).toContainText("1 of 6");

      await field(page).fill("nowhere in this document");
      await expect(bar(page)).toContainText("No results");

      await field(page).press("Escape");
      await expect(bar(page)).toBeHidden();
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await openFind(app, page);
      await reader(page, "research.md").click();
      await expect(field(page)).not.toBeFocused();
      await page.keyboard.press("Escape");
      await expect(bar(page)).toBeHidden();
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    },
    { env: fakeClaude() },
  );
});

test("the same walk works in the Source view, in a code file, and survives a change of tab", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder, worktree } = await createTask(
        app,
        page,
        "Find in the source",
      );
      writeTaskDocument(taskFolder, "research.md", research());
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n\nNothing.\n");
      writeWorktreeFile(
        worktree,
        "src/router.ts",
        "export const router = 1;\nexport const other = router + 1;\n",
      );
      await openFile(page, "research.md");
      await showView(page, "Source");

      await openFind(app, page);
      await field(page).fill("idempotency");
      await expect(bar(page)).toContainText("1 of 6");
      await field(page).press("Enter");
      await expect(bar(page)).toContainText("2 of 6");

      const files = await openAddFile(page);
      await searchFiles(files).fill("notes");
      await foundFiles(files)
        .getByRole("option", { name: /notes\.md/ })
        .click();
      await expect(reader(page, "notes.md")).toBeVisible();
      await tab(page, "research.md").click();
      await expect(field(page)).toHaveValue("idempotency");
      await expect(bar(page)).toContainText("2 of 6");

      const popover = await openAddFile(page);
      await searchFiles(popover).fill("router");
      await foundFiles(popover)
        .getByRole("option", { name: /router\.ts/ })
        .click();
      await expect(reader(page, "router.ts, source")).toBeVisible();
      await openFind(app, page);
      await field(page).fill("router");
      await expect(bar(page)).toContainText("1 of 2");
    },
    { env: fakeClaude() },
  );
});

test("⌘F finds inside a rendered .html, with the focus in the frame too", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Find in a report");
      writeTaskDocument(taskFolder, "report.html", REPORT);
      await openFile(page, "report.html");
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Redis vs memory" }),
      ).toBeVisible();

      await frame.getByRole("heading", { name: "Redis vs memory" }).click();
      await openFind(app, page);
      await field(page).fill("redis");

      await expect(bar(page)).toContainText("1 of 3");
      await expect.poll(() => highlighted(frame, "reader-find")).toBe(2);
      await field(page).press("Enter");
      await field(page).press("Enter");
      await expect(bar(page)).toContainText("3 of 3");
      await field(page).press("Escape");
      await expect(bar(page)).toBeHidden();
    },
    { env: fakeClaude() },
  );
});

test("⌘F still finds inside a rendered .html after switching to another tab and back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Find after a tab");
      writeTaskDocument(taskFolder, "report.html", REPORT);
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n\nShort.\n");
      await openFile(page, "report.html");
      await reloadWithTab(
        page,
        `.verdikt/tasks/${basename(taskFolder)}/notes.md`,
      );
      await expect(
        htmlFrame(page, "report.html").getByRole("heading", {
          name: "Redis vs memory",
        }),
      ).toBeVisible();
      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();

      await tab(page, "report.html").click();
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Redis vs memory" }),
      ).toBeVisible();
      await openFind(app, page);
      await field(page).fill("redis");

      await expect(bar(page)).toContainText("1 of 3");
      await expect.poll(() => highlighted(frame, "reader-find")).toBe(2);
    },
    { env: fakeClaude() },
  );
});
