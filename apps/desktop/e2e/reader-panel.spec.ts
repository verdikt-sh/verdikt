import { chmodSync, existsSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude, scanBothThemes } from "./new-task-screen.js";
import {
  agentWrites,
  backToClaude,
  taskDocumentRow,
  taskDocumentList,
  emptyFramesShowing,
  expectRightPanelWidth,
  fullPageButton,
  openAddFile,
  openFiles,
  reader,
  recordedPanelWidths,
  recordPanelWidths,
  reloadWithTab,
  tab,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";
import { showTaskView, taskRow } from "./session-status-screen.js";

const WINDOW = { width: 1440, height: 900 };
const READ_ONLY = 0o555;
const WRITABLE = 0o755;
const RUNS_AS_ROOT = process.getuid?.() === 0;

const PLAN = `# The plan

We limit every token to 100 requests per minute.

\`\`\`ts
export const limit = 100;
\`\`\`
`;

const NOTES = "# Notes\n\nWhat was found while working.\n";

test.afterEach(() => {
  cleanCreatedTasks();
});

async function sized(page: Page): Promise<void> {
  await page.setViewportSize(WINDOW);
}

function search(page: Page): Record<string, string> {
  return Object.fromEntries(new URL(page.url()).searchParams);
}

async function expectSidebarWidth(page: Page, width: number): Promise<void> {
  await expect
    .poll(async () =>
      Math.round(
        (
          await page
            .getByRole("complementary", { name: "Sidebar" })
            .boundingBox()
        )?.width ?? -1,
      ),
    )
    .toBe(width);
}

function folderOf(taskFolder: string): string {
  return `.verdikt/tasks/${basename(taskFolder)}`;
}

test("a .md the agent writes shows up in the panel above task.md, opens in a tab at the reading width, and closing it brings the list back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const created = await createTask(app, page, "Write a plan");
      const { taskFolder } = created;
      await backToClaude(page, created);
      await expect(taskDocumentRow(page, "task.md")).toBeVisible();
      await expectRightPanelWidth(page, 300);

      await agentWrites(page, `${folderOf(taskFolder)}/plan.md`);

      await expect(taskDocumentList(page).getByRole("listitem")).toHaveCount(2);
      await expect(
        taskDocumentList(page).getByRole("listitem").first(),
      ).toContainText("plan.md");
      await expect(
        taskDocumentList(page).getByRole("listitem").nth(1),
      ).toContainText("task.md");

      await recordPanelWidths(page);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(tab(page, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expectRightPanelWidth(page, 620);
      expect(await recordedPanelWidths(page)).toEqual([300, 620]);
      await expect(reader(page, "plan.md")).toBeVisible();
      await expect(
        taskPanel(page).getByRole("button", { name: "Open a file" }),
      ).toBeVisible();
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "false",
      );

      await recordPanelWidths(page);
      await taskPanel(page)
        .getByRole("button", { name: "Close plan.md", includeHidden: true })
        .click();
      await expect(taskDocumentList(page)).toBeVisible();
      await expectRightPanelWidth(page, 300);
      expect(await recordedPanelWidths(page)).toEqual([620, 300]);
      expect(search(page)).toEqual({});
    },
    { env: fakeClaude() },
  );
});

test("a document deleted from its header menu, once confirmed, leaves the task's folder, its tab and the list", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const created = await createTask(app, page, "Write a plan");
      const { taskFolder } = created;
      await backToClaude(page, created);
      await agentWrites(page, `${folderOf(taskFolder)}/plan.md`);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();

      await taskPanel(page)
        .getByRole("button", { name: "More actions" })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete plan.md?" });
      await dialog.getByRole("button", { name: "Delete" }).click();

      await expect(dialog).toBeHidden();
      await expect(tab(page, "plan.md")).toHaveCount(0);
      await expect(taskDocumentList(page).getByRole("listitem")).toHaveCount(1);
      await expect(taskDocumentRow(page, "task.md")).toBeVisible();
      expect(existsSync(join(taskFolder, "plan.md"))).toBe(false);
      expect(existsSync(join(taskFolder, "task.md"))).toBe(true);
    },
    { env: fakeClaude() },
  );
});

test("a deletion the disk refuses keeps the document's tab open and says which file and why", async () => {
  test.skip(RUNS_AS_ROOT, "root writes into a read-only folder");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const created = await createTask(app, page, "Write a plan");
      const { taskFolder } = created;
      await backToClaude(page, created);
      await agentWrites(page, `${folderOf(taskFolder)}/plan.md`);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      chmodSync(taskFolder, READ_ONLY);

      try {
        await taskPanel(page)
          .getByRole("button", { name: "More actions" })
          .click();
        await page.getByRole("menuitem", { name: "Delete" }).click();
        const dialog = page.getByRole("dialog", { name: "Delete plan.md?" });
        await dialog.getByRole("button", { name: "Delete" }).click();

        await expect(page.getByText("Couldn't delete plan.md")).toBeVisible();
        await expect(page.getByText("The folder is read-only")).toBeVisible();
        await expect(tab(page, "plan.md")).toHaveCount(1);
        await expect(reader(page, "plan.md")).toBeVisible();
        expect(existsSync(join(taskFolder, "plan.md"))).toBe(true);
      } finally {
        chmodSync(taskFolder, WRITABLE);
      }
    },
    { env: fakeClaude() },
  );
});

test("a tab never shown before appears without an empty frame, and the panel keeps each tab's place", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Read two notes");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      writeTaskDocument(taskFolder, "notes.md", NOTES);
      await expect(taskDocumentList(page).getByRole("listitem")).toHaveCount(3);

      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      const folder = folderOf(taskFolder);
      await reloadWithTab(page, `${folder}/notes.md`);
      await expect(tab(page, "notes.md")).toHaveAttribute(
        "aria-selected",
        "false",
      );
      await expect(reader(page, "plan.md")).toBeVisible();

      expect(await emptyFramesShowing(page, "notes.md")).toBe(0);
      await expect(reader(page, "notes.md")).toBeVisible();

      await tab(page, "plan.md").click();
      await taskPanel(page)
        .getByRole("button", { name: "Source" })
        .first()
        .click();
      await expect(reader(page, "plan.md, source")).toBeVisible();
      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();
      await tab(page, "plan.md").click();
      await expect(reader(page, "plan.md, source")).toBeVisible();
      expect(search(page)).toMatchObject({ dv: "source" });
    },
    { env: fakeClaude() },
  );
});

test("the tabs follow the user through the task, survive a reload, and come back as they were left", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Second task", {
        repo,
      });
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();

      await showTaskView(page, "Second task");
      await expect(tab(page, "plan.md")).toBeVisible();
      await expectRightPanelWidth(page, 620);

      await page.reload();
      await expect(tab(page, "plan.md")).toBeVisible();
      await expect(reader(page, "plan.md")).toBeVisible();

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      expect(search(page)).toEqual({});

      await taskRow(page, "Second task").click();
      await expect(tab(page, "plan.md")).toBeVisible();
      await expect(reader(page, "plan.md")).toBeVisible();
      await expectRightPanelWidth(page, 620);

      await taskPanel(page)
        .getByRole("button", { name: "Close plan.md", includeHidden: true })
        .click();
      await expect(tab(page, "plan.md")).toHaveCount(0);

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      await showTaskView(page, "Second task");
      await expect(taskDocumentList(page)).toBeVisible();
      await expect(tab(page, "plan.md")).toHaveCount(0);

      for (let step = 0; step < 4; step += 1) {
        await page.goBack();
        await expect(tab(page, "plan.md")).toHaveCount(0);
      }
    },
    { env: fakeClaude() },
  );
});

test("a tab closed within a task stays closed when the user steps back", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Step back");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      await showTaskView(page, "Step back");
      await expect(tab(page, "plan.md")).toBeVisible();

      await taskPanel(page)
        .getByRole("button", { name: "Close plan.md", includeHidden: true })
        .click();
      await expect(tab(page, "plan.md")).toHaveCount(0);
      await page.goBack();

      await expect(page).toHaveURL(/\/work(?:\?.*)?$/u);
      await expect(taskDocumentList(page)).toBeVisible();
      await expect(tab(page, "plan.md")).toHaveCount(0);
      await expect.poll(() => search(page)).toEqual({});
    },
    { env: fakeClaude() },
  );
});

test("a hidden tab keeps its place when the user comes back from another task", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Second task", {
        repo,
      });
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      writeTaskDocument(taskFolder, "notes.md", NOTES);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await taskPanel(page)
        .getByRole("button", { name: "Source" })
        .first()
        .click();
      await expect(reader(page, "plan.md, source")).toBeVisible();
      await reloadWithTab(page, `${folderOf(taskFolder)}/notes.md`);
      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      await taskRow(page, "Second task").click();
      await expect(reader(page, "notes.md")).toBeVisible();

      await tab(page, "plan.md").click();
      await expect(reader(page, "plan.md, source")).toBeVisible();
      expect(search(page)).toMatchObject({ dv: "source" });
    },
    { env: fakeClaude() },
  );
});

test("a document deleted outside the app is gone from the tabs on the way back, without a word", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Second task", {
        repo,
      });
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      writeTaskDocument(taskFolder, "notes.md", NOTES);
      await showTaskView(page, "Second task");
      const documents = page.getByRole("list", { name: "Documents" });
      for (const name of ["notes.md", "plan.md"]) {
        await documents
          .getByRole("listitem")
          .filter({ hasText: name })
          .getByRole("link")
          .click();
      }
      await expect(reader(page, "plan.md")).toBeVisible();

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      rmSync(join(taskFolder, "plan.md"));
      await taskRow(page, "Second task").click();

      await expect(reader(page, "notes.md")).toBeVisible();
      await expect(tab(page, "plan.md")).toHaveCount(0);
      await expect(page.getByText("plan.md is not in this task")).toHaveCount(
        0,
      );
    },
    { env: fakeClaude() },
  );
});

test("a card and a row of the task view open their document in the panel, and unfold it once hidden", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Open from the view");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await showTaskView(page, "Open from the view");
      await expect(taskDocumentList(page)).toBeVisible();
      const documents = page.getByRole("list", { name: "Documents" });

      await documents
        .getByRole("listitem")
        .filter({ hasText: "plan.md" })
        .getByRole("link")
        .click();
      await expect(reader(page, "plan.md")).toBeVisible();
      await expectRightPanelWidth(page, 620);

      await taskPanel(page)
        .getByRole("button", { name: "Close plan.md", includeHidden: true })
        .click();
      await expect(taskDocumentList(page)).toBeVisible();

      await page
        .getByRole("group", { name: "Layout" })
        .getByRole("link", { name: "List" })
        .click();
      await documents
        .getByRole("listitem")
        .filter({ hasText: "task.md" })
        .getByRole("link")
        .click();
      await expect(reader(page, "task.md")).toBeVisible();

      await taskPanel(page)
        .getByRole("button", { name: "Hide right panel" })
        .click();
      await expectRightPanelWidth(page, 0);
      await documents
        .getByRole("listitem")
        .filter({ hasText: "task.md" })
        .getByRole("link")
        .click();
      await expectRightPanelWidth(page, 620);
    },
    { env: fakeClaude() },
  );
});

test("dragging the panel widens it as far as the sidebar allows and writes that width into the URL, and a double-click gives back 620", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Resize the reader");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expectRightPanelWidth(page, 620);
      const handle = page.getByRole("separator", {
        name: "Resize right panel",
      });
      const box = await handle.boundingBox();
      if (box === null) throw new Error("the separator is not shown");

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 150, box.y + 40, {
        steps: 8,
      });
      await page.mouse.up();

      await expectRightPanelWidth(page, 740);
      await expectSidebarWidth(page, 260);
      expect(search(page)).toMatchObject({ dw: "740" });

      await handle.dblclick();
      await expectRightPanelWidth(page, 620);
      expect(search(page)).not.toHaveProperty("dw");
    },
    { env: fakeClaude() },
  );
});

test("a code block is coloured by the reader's worker while the page compiles no WebAssembly, and the reader passes axe in both themes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Colour the code");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();

      await expect(
        reader(page, "plan.md").locator("[data-ink]").first(),
      ).toBeVisible();
      const compiled = await page.evaluate(async () => {
        try {
          await WebAssembly.compile(
            new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
          );
          return true;
        } catch {
          return false;
        }
      });
      expect(compiled).toBe(false);
      await expect(openFiles(page)).toBeVisible();

      await scanBothThemes(page);
    },
    { env: fakeClaude() },
  );
});

test("the + opens the files of the task in a popover, marks the open ones, and opens another one as a tab", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Add a tab");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      writeTaskDocument(taskFolder, "notes.md", NOTES);
      await expect(taskDocumentList(page).getByRole("listitem")).toHaveCount(3);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();

      const popover = await openAddFile(page);
      await expect(
        popover.getByRole("button", { name: "Copy branch name" }),
      ).toBeVisible();
      const artifacts = popover.getByRole("list", { name: "Artifacts" });
      await expect(
        artifacts.getByRole("link", { name: /plan\.md/ }),
      ).toHaveAttribute("data-open", "");
      await artifacts.getByRole("link", { name: /notes\.md/ }).click();

      await expect(popover).toBeHidden();
      await expect(tab(page, "notes.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(tab(page, "plan.md")).toBeVisible();
      await expect(reader(page, "notes.md")).toBeVisible();
      expect(search(page)).toMatchObject({
        doc: `${folderOf(taskFolder)}/notes.md`,
      });

      const again = await openAddFile(page);
      await page.keyboard.press("Escape");
      await expect(again).toBeHidden();
    },
    { env: fakeClaude() },
  );
});

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("not on screen");
  return box;
}

async function appRegionsAt(
  page: Page,
  points: readonly (readonly [number, number])[],
): Promise<string[]> {
  return page.evaluate(
    (at) =>
      at.map(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit === null
          ? "none"
          : getComputedStyle(hit).getPropertyValue("-webkit-app-region");
      }),
    points,
  );
}

test("tabs past the panel's width fade at the edge they hide behind, scroll with the wheel, and leave no gap that drags the window", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Read many notes");
      const names = Array.from(
        { length: 6 },
        (_, index) => `a-rather-long-note-name-${index + 1}.md`,
      );
      const [first = "", , , , , last = ""] = names;
      for (const name of names) writeTaskDocument(taskFolder, name, NOTES);
      await expect(taskDocumentList(page).getByRole("listitem")).toHaveCount(7);
      await taskDocumentRow(page, first).getByRole("link").click();
      await expect(reader(page, first)).toBeVisible();
      const folder = folderOf(taskFolder);
      await page.evaluate(
        (paths) => {
          const url = new URL(location.href);
          url.searchParams.set("tabs", JSON.stringify(paths));
          history.replaceState(history.state, "", url);
        },
        names.map((name) => `${folder}/${name}`),
      );
      await page.reload();
      const strip = openFiles(page);
      await expect(strip.getByRole("tab")).toHaveCount(6);

      await expect(strip).toHaveAttribute("data-overflow-end", "");
      await expect(strip).not.toHaveAttribute("data-overflow-start");

      await tab(page, last).click();
      await expect(strip).toHaveAttribute("data-overflow-start", "");
      await expect(strip).not.toHaveAttribute("data-overflow-end");

      const bar = await boxOf(strip);
      await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
      await page.mouse.wheel(0, -2000);
      await expect(strip).not.toHaveAttribute("data-overflow-start");
      await expect(strip).toHaveAttribute("data-overflow-end", "");

      const shown = await boxOf(tab(page, first));
      const regions = await appRegionsAt(page, [
        [shown.x + shown.width + 1, shown.y + 4],
        [shown.x + 8, bar.y + 1],
      ]);
      expect(regions).toEqual(["no-drag", "no-drag"]);
    },
    { env: fakeClaude() },
  );
});
