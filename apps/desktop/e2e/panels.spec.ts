import { rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { MACOS_TAG, withApp } from "./launch-app.js";
import { fakeClaude, heading } from "./new-task-screen.js";
import {
  reader,
  tab,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import { reopenApp } from "./server-screen.js";
import { taskRow } from "./session-status-screen.js";

type Widths = { sidebar: number; main: number; right: number };

const WINDOW = { width: 1280, height: 820 };
const LIGHTS = process.platform === "darwin" ? 84 : 12;
const FULL_SCREEN_MESSAGE = "verdikt:full-screen";
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  await createTask(app, page, "Lay out the panels");
  return page;
}

function readWidths(page: Page): Promise<Widths> {
  return page.evaluate(() => {
    const [sidebar = -1, main = -1, right = -1] = [
      "sidebar",
      "main",
      "right-panel",
    ].map((id) =>
      Math.round(
        document.getElementById(id)?.getBoundingClientRect().width ?? -1,
      ),
    );
    return { sidebar, main, right };
  });
}

async function expectWidths(page: Page, expected: Partial<Widths>) {
  await expect.poll(() => readWidths(page)).toMatchObject(expected);
}

function separator(page: Page, name: string): Locator {
  return page.getByRole("separator", { name });
}

function edgeHandle(page: Page, side: "sidebar" | "right"): Locator {
  return page.locator(`button[data-side="${side}"]`);
}

async function grab(handle: Locator): Promise<{ x: number; y: number }> {
  const box = await handle.boundingBox();
  if (box === null) throw new Error("the separator is not shown");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, handle: Locator, by: number): Promise<void> {
  const start = await grab(handle);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + by, start.y, { steps: 8 });
  await page.mouse.up();
}

type Saved = Record<"sidebar" | "right", { width: number; folded: boolean }> & {
  reading: { width: number };
};

async function saved(page: Page): Promise<Saved | null> {
  const stored = await page.evaluate(() =>
    localStorage.getItem("verdikt:panels"),
  );
  return stored === null ? null : (JSON.parse(stored) as Saved);
}

async function narrowWindow(app: ElectronApplication, page: Page) {
  await resizeWindow(app, { width: 720, height: 480 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(720);
}

async function widenWindow(app: ElectronApplication, page: Page) {
  await resizeWindow(app, WINDOW);
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(WINDOW.width);
}

function resizeWindow(app: ElectronApplication, size: typeof WINDOW) {
  return app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(width, height);
  }, size);
}

test("opens on the sidebar, the main panel and the right panel at their default widths", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);

    await expect(
      page.getByRole("complementary", { name: "Sidebar" }),
    ).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(
      page.getByRole("complementary", { name: "Task panel" }),
    ).toBeVisible();
    await expectWidths(page, {
      sidebar: 260,
      main: WINDOW.width - 260 - 300,
      right: 300,
    });
    await expect(page.getByRole("main")).toHaveCount(1);
  });
});

test("a hidden panel comes back from its edge handle at the width it had", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await drag(page, separator(page, "Resize sidebar"), 60);
    await expectWidths(page, { sidebar: 320 });

    await page.getByRole("button", { name: "Hide sidebar" }).click();
    await expectWidths(page, { sidebar: 0, right: 300 });
    await expect(separator(page, "Resize sidebar")).toBeHidden();
    await edgeHandle(page, "sidebar").click();
    await expectWidths(page, { sidebar: 320, right: 300 });

    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expectWidths(page, { sidebar: 320, right: 0 });
    await edgeHandle(page, "right").click();
    await expectWidths(page, { sidebar: 320, right: 300 });
    await expect(edgeHandle(page, "sidebar")).toHaveCount(0);
    await expect(edgeHandle(page, "right")).toHaveCount(0);
  });
});

test("the main header shows a folded panel back", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    const header = page.getByRole("banner");

    await page.getByRole("button", { name: "Hide sidebar" }).click();
    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expectWidths(page, { sidebar: 0, main: WINDOW.width, right: 0 });

    const showSidebar = header.getByRole("button", { name: "Show sidebar" });
    const back = header.getByRole("button", { name: "Back", exact: true });
    await expect.poll(async () => (await back.boundingBox())?.x).toBe(LIGHTS);
    await showSidebar.click();
    await header.getByRole("button", { name: "Show right panel" }).click();
    await expectWidths(page, { sidebar: 260, right: 300 });
  });
});

test("dragging an edge resizes its panel and a double-click gives back the default width", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);

    await drag(page, separator(page, "Resize sidebar"), 80);
    await drag(page, separator(page, "Resize right panel"), -80);
    await expectWidths(page, {
      sidebar: 340,
      main: WINDOW.width - 340 - 380,
      right: 380,
    });

    await separator(page, "Resize sidebar").dblclick();
    await separator(page, "Resize right panel").dblclick();
    await expectWidths(page, { sidebar: 260, right: 300 });
  });
});

test("dragging past the minimum folds the panel during the drag, and its handle reopens it at the width it had", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await drag(page, separator(page, "Resize sidebar"), 40);
    await expectWidths(page, { sidebar: 300 });

    const start = await grab(separator(page, "Resize sidebar"));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(150, start.y, { steps: 8 });
    await expectWidths(page, { sidebar: 200 });
    await page.mouse.move(120, start.y, { steps: 4 });
    await expectWidths(page, { sidebar: 0 });
    await expect(page.getByRole("banner")).toHaveAttribute(
      "data-sidebar-folded",
      "true",
    );
    await expect(page.getByRole("banner")).toHaveCSS(
      "padding-left",
      `${LIGHTS}px`,
    );
    await page.mouse.up();

    await expect(edgeHandle(page, "sidebar")).toBeVisible();
    await edgeHandle(page, "sidebar").click();
    await expectWidths(page, { sidebar: 300 });
  });
});

function tellFullScreen(
  app: ElectronApplication,
  fullScreen: boolean,
): Promise<void> {
  return app.evaluate(
    ({ BrowserWindow }, { channel, value }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(channel, value);
    },
    { channel: FULL_SCREEN_MESSAGE, value: fullScreen },
  );
}

test(
  "the header keeps clear of the window controls while the sidebar is folded, and takes their room back in full screen",
  { tag: MACOS_TAG },
  async () => {
    test.skip(
      process.platform !== "darwin",
      "only macOS draws its window controls over the page",
    );
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      const header = page.getByRole("banner");
      await expect(header).toHaveCSS("padding-left", "12px");

      await page.getByRole("button", { name: "Hide sidebar" }).click();
      await expectWidths(page, { sidebar: 0 });
      await expect(header).toHaveCSS("padding-left", `${LIGHTS}px`);

      await tellFullScreen(app, true);
      await expect(header).toHaveCSS("padding-left", "12px");

      await tellFullScreen(app, false);
      await expect(header).toHaveCSS("padding-left", `${LIGHTS}px`);
    });
  },
);

test("widths and folds survive a reload and a relaunch", async () => {
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  try {
    const work = await withApp(
      userData,
      async (app) => {
        const page = await openApp(app);
        await drag(page, separator(page, "Resize sidebar"), 80);
        await page.getByRole("button", { name: "Hide right panel" }).click();
        await expectWidths(page, { sidebar: 340, right: 0 });

        await page.reload();
        await expect(page.getByRole("main")).toBeVisible();
        await expectWidths(page, { sidebar: 340, right: 0 });
        return page.url();
      },
      { home },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(page).toHaveURL(TASK_VIEW);
        await page.goto(work);
        await expect(page.getByRole("region", { name: "Task" })).toBeVisible();
        await expectWidths(page, { sidebar: 340, right: 0 });
        await edgeHandle(page, "right").click();
        await expectWidths(page, { sidebar: 340, right: 300 });
      },
      { home },
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("each task's tabs come back after the app quits and launches again", async () => {
  test.setTimeout(180_000);
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  const options = { env: fakeClaude(), home };
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(heading(page)).toBeVisible();
        const first = await createTask(app, page, "First task");
        writeTaskDocument(first.taskFolder, "plan.md", "# The plan\n");
        await taskDocumentRow(page, "plan.md").getByRole("link").click();
        await expect(reader(page, "plan.md")).toBeVisible();
        const second = await createTask(app, page, "Second task", {
          repo: first.repo,
        });
        writeTaskDocument(second.taskFolder, "notes.md", "# Notes\n");
        await taskDocumentRow(page, "notes.md").getByRole("link").click();
        await expect(reader(page, "notes.md")).toBeVisible();
      },
      options,
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(reader(page, "notes.md")).toBeVisible();
        await expect(tab(page, "plan.md")).toHaveCount(0);
        await taskRow(page, "First task").click();
        await expect(reader(page, "plan.md")).toBeVisible();
        await expect(tab(page, "notes.md")).toHaveCount(0);
        await taskRow(page, "Second task").click();
        await expect(reader(page, "notes.md")).toBeVisible();
      },
      options,
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("a narrow window keeps the main panel at 440 px, keeps the panel last resized, and gives the wanted widths back when it widens", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await drag(page, separator(page, "Resize sidebar"), 40);
    await expectWidths(page, { sidebar: 300 });
    const before = await saved(page);

    await narrowWindow(app, page);
    await expectWidths(page, { sidebar: 280, main: 440, right: 0 });
    await expect(edgeHandle(page, "right")).toBeVisible();
    expect(await saved(page)).toEqual(before);

    await widenWindow(app, page);
    await expectWidths(page, { sidebar: 300, right: 300 });
    expect(await saved(page)).toEqual(before);
  });
});

test("a panel the narrow window folds shows as folded and comes back from its handle", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    const header = page.getByRole("banner");
    await narrowWindow(app, page);
    await expectWidths(page, { sidebar: 0, right: 280 });

    await expect(edgeHandle(page, "sidebar")).toBeVisible();
    await expect(
      header.getByRole("button", { name: "Show sidebar" }),
    ).toBeVisible();
    await expect(header).toHaveAttribute("data-sidebar-folded", "true");
    await expect(separator(page, "Resize sidebar")).toBeHidden();

    await edgeHandle(page, "sidebar").click();
    await expectWidths(page, { sidebar: 260, main: 460, right: 0 });
    await expect(edgeHandle(page, "sidebar")).toHaveCount(0);
    await expect(header).toHaveAttribute("data-sidebar-folded", "false");
    await expect(edgeHandle(page, "right")).toBeVisible();

    await header.getByRole("button", { name: "Show right panel" }).click();
    await expectWidths(page, { sidebar: 0, main: 440, right: 280 });

    await widenWindow(app, page);
    await expectWidths(page, { sidebar: 260, right: 300 });
    await expect(edgeHandle(page, "sidebar")).toHaveCount(0);
    await expect(edgeHandle(page, "right")).toHaveCount(0);
  });
});

const PRESS_SETTLES_MS = 300;

async function pressInPlace(page: Page, handle: Locator): Promise<void> {
  const before = await handle.boundingBox();
  if (before === null) throw new Error("The handle is not shown.");
  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  await page.waitForTimeout(PRESS_SETTLES_MS);
  expect(await handle.boundingBox()).toEqual(before);
  await page.mouse.up();
}

test("an edge handle stays in place while pressed, and opens its panel on release, on both sides", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await narrowWindow(app, page);
    await expectWidths(page, { sidebar: 0, right: 280 });

    await pressInPlace(page, edgeHandle(page, "sidebar"));
    await expectWidths(page, { sidebar: 260, right: 0 });

    await pressInPlace(page, edgeHandle(page, "right"));
    await expectWidths(page, { sidebar: 0, right: 280 });
  });
});

test("showing the right panel in a narrow window folds the sidebar, and the wide window gives both widths back", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await drag(page, separator(page, "Resize sidebar"), 40);
    await drag(page, separator(page, "Resize right panel"), -80);
    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expectWidths(page, { sidebar: 300, right: 0 });

    await narrowWindow(app, page);
    await expectWidths(page, { sidebar: 280, main: 440, right: 0 });

    await page
      .getByRole("banner")
      .getByRole("button", { name: "Show right panel" })
      .click();
    await expectWidths(page, { sidebar: 0, main: 440, right: 280 });
    await expect(edgeHandle(page, "sidebar")).toBeVisible();

    await widenWindow(app, page);
    await expectWidths(page, { sidebar: 300, right: 380 });
    expect(await saved(page)).toEqual({
      sidebar: { width: 300, folded: false },
      right: { width: 380, folded: false },
      reading: { width: 620 },
    });
  });
});

test("dragging one edge saves only its own panel, and a double-click resets the panel it edges", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await drag(page, separator(page, "Resize sidebar"), 80);
    await expectWidths(page, { sidebar: 340, right: 300 });

    await drag(page, separator(page, "Resize right panel"), -260);
    await expectWidths(page, { sidebar: 320, main: 440, right: 520 });
    expect(await saved(page)).toEqual({
      sidebar: { width: 340, folded: false },
      right: { width: 520, folded: false },
      reading: { width: 620 },
    });

    await page.getByRole("button", { name: "Hide right panel" }).click();
    await expectWidths(page, { sidebar: 340, right: 0 });
    await edgeHandle(page, "right").click();
    await expectWidths(page, { sidebar: 320, right: 520 });

    await separator(page, "Resize sidebar").dblclick();
    await expectWidths(page, { sidebar: 260, right: 520 });
    await separator(page, "Resize right panel").dblclick();
    await expectWidths(page, { sidebar: 260, right: 300 });
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`the shell meets WCAG 2.2 AA in the ${theme} theme, panels open and folded`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /dark/ : /^(?!.*dark)/,
      );

      await expectNoAccessibilityViolations(page, { electron: true });

      await page.getByRole("button", { name: "Hide sidebar" }).click();
      await page.getByRole("button", { name: "Hide right panel" }).click();
      await expectWidths(page, { sidebar: 0, right: 0 });
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });
}
