import { basename } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import {
  SHORTCUT_MESSAGE,
  type ShortcutFired,
} from "@repo/sdk/electron-bridge";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { countPageKeys, pageKeys, sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { fakeClaude, scanBothThemes } from "./new-task-screen.js";
import {
  fullPageButton,
  openAddFile,
  openFiles,
  reader,
  tab,
  taskDocumentList,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";
import { showTaskView, taskRow } from "./session-status-screen.js";
import { focusTerminal, terminalScreen } from "./terminal-screen.js";

const WINDOW = { width: 1440, height: 900 };

const SIDEBAR = 260;

const READING = 620;

const LIGHTS = process.platform === "darwin" ? 84 : 0;

const PLAN = "# The plan\n\n## Rollout\n\nShip it behind a flag.\n";

const NOTES = "# Notes\n\nWhat was found while working.\n";

const SENT = "__verdiktSentShortcuts";

test.afterEach(() => {
  cleanCreatedTasks();
});

function search(page: Page): Record<string, string> {
  return Object.fromEntries(new URL(page.url()).searchParams);
}

function folderOf(taskFolder: string): string {
  return `.verdikt/tasks/${basename(taskFolder)}`;
}

async function boxOf(
  locator: Locator,
): Promise<{ x: number; width: number; right: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("the element is not shown");
  return {
    x: Math.round(box.x),
    width: Math.round(box.width),
    right: Math.round(box.x + box.width),
  };
}

async function expectPanelAt(
  page: Page,
  at: { x: number; width: number },
): Promise<void> {
  await expect.poll(() => boxOf(taskPanel(page))).toMatchObject(at);
}

function tableOfContents(page: Page): Locator {
  return taskPanel(page).getByRole("navigation", {
    name: "Table of contents",
  });
}

function outlineEdge(page: Page): Locator {
  return taskPanel(page).getByRole("button", { name: "Table of contents" });
}

function tabNames(page: Page): Promise<string[]> {
  return openFiles(page).getByRole("tab").allTextContents();
}

async function openTask(
  app: ElectronApplication,
  page: Page,
  prompt: string,
): Promise<string> {
  await page.setViewportSize(WINDOW);
  const { taskFolder } = await createTask(app, page, prompt);
  writeTaskDocument(taskFolder, "plan.md", PLAN);
  writeTaskDocument(taskFolder, "notes.md", NOTES);
  await expect(taskDocumentRow(page, "notes.md")).toBeVisible();
  return taskFolder;
}

async function openTab(page: Page, name: string): Promise<void> {
  await taskDocumentRow(page, name).getByRole("link").click();
  await expect(reader(page, name)).toBeVisible();
}

async function addTab(page: Page, name: string): Promise<void> {
  const popover = await openAddFile(page);
  await popover
    .getByRole("list", { name: "Artifacts" })
    .getByRole("link", { name })
    .click();
  await expect(reader(page, name)).toBeVisible();
}

async function recordSentShortcuts(app: ElectronApplication): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, names) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents;
      if (contents === undefined) return;
      const sent: unknown[] = [];
      Reflect.set(globalThis, names.record, sent);
      const send = contents.send.bind(contents);
      contents.send = (channel: string, ...args: unknown[]) => {
        if (channel === names.channel) sent.push(args[0]);
        send(channel, ...args);
      };
    },
    { record: SENT, channel: SHORTCUT_MESSAGE },
  );
}

function sentShortcuts(app: ElectronApplication): Promise<ShortcutFired[]> {
  return app.evaluate(
    (_, record) => (Reflect.get(globalThis, record) ?? []) as ShortcutFired[],
    SENT,
  );
}

const FULL_PAGE_KEYS = shortcut("show-file-full-page");

const CLOSE_TAB_KEYS = shortcut("close-tab");

test("the full page covers everything right of the sidebar from its button, ⇧⌘↵ and Esc, and a session brings the panel back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Read full page");
      await openTab(page, "plan.md");
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });
      await expect(outlineEdge(page)).toBeVisible();
      await expect(tableOfContents(page)).toHaveCount(0);
      const terminal = await boxOf(terminalScreen(page));

      await fullPageButton(page).click();
      await expectPanelAt(page, {
        x: SIDEBAR,
        width: WINDOW.width - SIDEBAR,
      });
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(
        page.getByRole("complementary", { name: "Sidebar" }),
      ).toBeVisible();
      await expect(
        taskPanel(page).getByRole("button", { name: "Hide right panel" }),
      ).toBeVisible();
      await expect(reader(page, "plan.md")).toBeFocused();
      await expect(tableOfContents(page)).toHaveCount(0);
      await outlineEdge(page).hover();
      await expect(tableOfContents(page)).toBeVisible();
      await expect(
        tableOfContents(page).locator("[aria-current='location']"),
      ).toHaveCount(1);
      await reader(page, "plan.md").hover();
      await expect(tableOfContents(page)).toHaveCount(0);
      expect(search(page)).toMatchObject({ full: "true" });
      expect(await boxOf(terminalScreen(page))).toEqual(terminal);

      await page.keyboard.press("Escape");
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });

      await sendKeys(app, FULL_PAGE_KEYS);
      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });
      await sendKeys(app, FULL_PAGE_KEYS);
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });

      await fullPageButton(page).click();
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 2 })
        .first()
        .click();
      await expect(page).toHaveURL(/\/sessions\//u);
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });
      expect(search(page)).not.toHaveProperty("full");
      await expect(tab(page, "plan.md")).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("dragging the panel past the session's minimum shows the file full page, and leaving it gives back the last width", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Drag to full page");
      await openTab(page, "plan.md");
      const handle = page.getByRole("separator", {
        name: "Resize right panel",
      });
      const box = await handle.boundingBox();
      if (box === null) throw new Error("the separator is not shown");
      const y = box.y + box.height / 2;
      const dragTo = (x: number): Promise<void> =>
        page.mouse.move(x, y, { steps: 8 });
      const full = { x: SIDEBAR, width: WINDOW.width - SIDEBAR };
      const widest = { x: SIDEBAR + 440, width: WINDOW.width - SIDEBAR - 440 };

      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await dragTo(WINDOW.width - 700);
      await page.mouse.up();
      const last = { x: WINDOW.width - 700, width: 700 };
      await expectPanelAt(page, last);
      const terminal = await boxOf(terminalScreen(page));

      await page.mouse.move(last.x, y);
      await page.mouse.down();
      await dragTo(SIDEBAR + 440 - 60);
      await expectPanelAt(page, widest);
      await dragTo(SIDEBAR + 440 - 90);
      await expectPanelAt(page, full);
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await dragTo(SIDEBAR + 440 - 60);
      await expectPanelAt(page, widest);
      await dragTo(SIDEBAR + 440 - 90);
      await expectPanelAt(page, full);
      await page.keyboard.press("Escape");
      await expectPanelAt(page, widest);
      await dragTo(40);
      await expectPanelAt(page, full);
      await page.mouse.up();
      await expectPanelAt(page, full);
      expect(search(page)).toMatchObject({ full: "true", dw: "700" });
      await expect.poll(() => boxOf(terminalScreen(page))).toEqual(terminal);

      await page.keyboard.press("Escape");
      await expectPanelAt(page, last);
      expect(search(page)).not.toHaveProperty("full");
      expect(await boxOf(terminalScreen(page))).toEqual(terminal);

      const edge = await page
        .getByRole("separator", { name: "Resize sidebar" })
        .boundingBox();
      if (edge === null)
        throw new Error("the sidebar's separator is not shown");
      await page.mouse.move(edge.x + edge.width / 2, y);
      await page.mouse.down();
      await dragTo(edge.x + edge.width / 2 + 30);
      await page.mouse.up();
      await expect
        .poll(() => boxOf(page.getByRole("complementary", { name: "Sidebar" })))
        .toMatchObject({ width: SIDEBAR + 30 });
    },
    { env: fakeClaude() },
  );
});

test("a wide window lets the panel go past 900 px", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Read wide");
      await openTab(page, "plan.md");
      await page.setViewportSize({ width: 2000, height: 900 });
      await expectPanelAt(page, { x: 2000 - READING, width: READING });
      const handle = await page
        .getByRole("separator", { name: "Resize right panel" })
        .boundingBox();
      if (handle === null) throw new Error("the separator is not shown");
      const y = handle.y + handle.height / 2;

      await page.mouse.move(handle.x + handle.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(800, y, { steps: 8 });
      await page.mouse.up();

      await expectPanelAt(page, { x: 800, width: 1200 });
      expect(search(page)).toMatchObject({ dw: "1200" });
    },
    { env: fakeClaude() },
  );
});

test("the full page comes back with its task, and Esc leaves it for good within the task", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Read full page", {
        repo,
      });
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await openTab(page, "plan.md");
      await fullPageButton(page).click();
      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      expect(search(page)).not.toHaveProperty("full");
      await taskRow(page, "Read full page").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });
      expect(search(page)).toMatchObject({ full: "true" });

      await page.keyboard.press("Escape");
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });
      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      await taskRow(page, "Read full page").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });
      expect(search(page)).not.toHaveProperty("full");
    },
    { env: fakeClaude() },
  );
});

test("Hide right panel leaves the full page and hides the panel, and Show right panel brings it back beside the main area", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Hide the full page");
      await openTab(page, "plan.md");
      const hide = taskPanel(page).getByRole("button", {
        name: "Hide right panel",
      });
      const besideMain = await hide.boundingBox();
      await fullPageButton(page).click();
      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });
      expect(await hide.boundingBox()).toEqual(besideMain);

      await hide.click();

      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.getElementById("right-panel")?.getBoundingClientRect()
                .width,
          ),
        )
        .toBe(0);
      expect(search(page)).not.toHaveProperty("full");

      await page
        .getByRole("banner")
        .getByRole("button", { name: "Show right panel" })
        .click();
      await expectPanelAt(page, {
        x: WINDOW.width - READING,
        width: READING,
      });
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    },
    { env: fakeClaude() },
  );
});

test("without the sidebar, the full page starts at the window's edge and its tabs after the lights", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Read without the sidebar");
      await openTab(page, "plan.md");
      await sendKeys(app, shortcut("toggle-sidebar"));
      await expect(
        page.getByRole("button", { name: "Show sidebar" }).first(),
      ).toBeVisible();

      await fullPageButton(page).click();

      await expectPanelAt(page, { x: 0, width: WINDOW.width });
      expect((await boxOf(openFiles(page))).x).toBeGreaterThanOrEqual(LIGHTS);
      await scanBothThemes(page);
    },
    { env: fakeClaude() },
  );
});

test("⌘W closes the tab on display, and does nothing without a tab or while the terminal has focus, while Close Window moves to ⇧⌘W", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTask(app, page, "Close with the keyboard");
      await openTab(page, "plan.md");
      await addTab(page, "notes.md");
      await recordSentShortcuts(app);
      await countPageKeys(page);

      await sendKeys(app, CLOSE_TAB_KEYS);
      await expect(tab(page, "notes.md")).toHaveCount(0);
      await expect(reader(page, "plan.md")).toBeVisible();
      await sendKeys(app, CLOSE_TAB_KEYS);
      await expect(taskDocumentRow(page, "plan.md")).toBeVisible();
      await sendKeys(app, CLOSE_TAB_KEYS);

      await expect
        .poll(() => sentShortcuts(app))
        .toEqual([
          { id: "close-tab", index: 0 },
          { id: "close-tab", index: 0 },
          { id: "close-tab", index: 0 },
        ]);
      expect(await pageKeys(page)).not.toContainEqual(
        expect.stringContaining("KeyW"),
      );
      expect(search(page)).toEqual({});

      await openTab(page, "plan.md");
      await focusTerminal(page);
      await sendKeys(app, CLOSE_TAB_KEYS);
      await expect.poll(() => sentShortcuts(app)).toHaveLength(4);
      await expect(reader(page, "plan.md")).toBeVisible();
      expect(await pageKeys(page)).not.toContainEqual(
        expect.stringContaining("KeyW"),
      );

      const closeWindow = await app.evaluate(({ Menu }) => {
        const item = Menu.getApplicationMenu()
          ?.items.flatMap((menu) => menu.submenu?.items ?? [])
          .find((entry) => entry.role === "close");
        return { label: item?.label, accelerator: item?.accelerator };
      });
      expect(closeWindow).toEqual({
        label: "Close Window",
        accelerator:
          process.platform === "darwin" ? "Shift+Command+W" : "Ctrl+Shift+Q",
      });
    },
    { env: fakeClaude() },
  );
});

test("dragging a tab reorders the tabs, and Esc cancels the drag without leaving the full page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskFolder = await openTask(app, page, "Reorder the tabs");
      await openTab(page, "plan.md");
      await addTab(page, "notes.md");
      expect(await tabNames(page)).toEqual(["plan.md", "notes.md"]);
      const folder = folderOf(taskFolder);

      const plan = await tab(page, "plan.md").boundingBox();
      const notes = await tab(page, "notes.md").boundingBox();
      if (plan === null || notes === null) throw new Error("no tabs shown");
      const y = plan.y + plan.height / 2;
      await page.mouse.move(plan.x + 10, y);
      await page.mouse.down();
      await page.mouse.move(notes.x + notes.width - 4, y, { steps: 8 });
      await page.mouse.up();

      await expect.poll(() => tabNames(page)).toEqual(["notes.md", "plan.md"]);
      expect(search(page)).toMatchObject({ doc: `${folder}/plan.md` });

      await fullPageButton(page).click();
      const lifted = await tab(page, "plan.md").boundingBox();
      if (lifted === null) throw new Error("no tab shown");
      await page.mouse.move(lifted.x + 10, lifted.y + lifted.height / 2);
      await page.mouse.down();
      await page.mouse.move(lifted.x - 120, lifted.y + lifted.height / 2, {
        steps: 8,
      });
      await page.keyboard.press("Escape");
      await page.mouse.up();

      expect(await tabNames(page)).toEqual(["notes.md", "plan.md"]);
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    },
    { env: fakeClaude() },
  );
});

test("the tab menu opens a tab full page and closes it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskFolder = await openTask(app, page, "Use the tab menu");
      await openTab(page, "plan.md");
      await addTab(page, "notes.md");

      await tab(page, "plan.md").click({ button: "right" });
      const menu = page.getByRole("menu");
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Open full page",
        `Close${process.platform === "darwin" ? "⌘W" : "Ctrl+Shift+W"}`,
      ]);
      await menu.getByRole("menuitem", { name: "Open full page" }).click();

      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });
      expect(search(page)).toMatchObject({
        doc: `${folderOf(taskFolder)}/plan.md`,
        full: "true",
      });

      await tab(page, "notes.md").click({ button: "right" });
      await page.getByRole("menuitem", { name: /^Close/u }).click();
      await expect(tab(page, "notes.md")).toHaveCount(0);
      await expect(reader(page, "plan.md")).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("the full page button stays in reach of a 380 px panel full of tabs", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskFolder = await openTask(app, page, "Narrow the reader");
      const names = ["one", "two", "three", "four", "five", "six"].map((name) =>
        writeTaskDocument(taskFolder, `${name}.md`, `# ${name}\n`),
      );
      const folder = folderOf(taskFolder);
      await expect(taskDocumentRow(page, "six.md")).toBeVisible();
      await openTab(page, "plan.md");

      await page.evaluate(
        (paths) => {
          const url = new URL(location.href);
          url.searchParams.set("tabs", JSON.stringify(paths));
          url.searchParams.set("dw", "380");
          history.replaceState(history.state, "", url);
        },
        names.map((name) => `${folder}/${name}`),
      );
      await page.reload();
      await expect(openFiles(page).getByRole("tab")).toHaveCount(7);

      const panel = await boxOf(taskPanel(page));
      expect(panel.width).toBe(380);
      await expect(fullPageButton(page)).toBeInViewport();
      expect((await boxOf(fullPageButton(page))).right).toBeLessThanOrEqual(
        panel.right,
      );
      await fullPageButton(page).click();
      await expectPanelAt(page, { x: SIDEBAR, width: WINDOW.width - SIDEBAR });
    },
    { env: fakeClaude() },
  );
});
