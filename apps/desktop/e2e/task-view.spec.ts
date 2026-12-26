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
import { atWideWindow, expectLayoutUncovered } from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { reader, taskPanel, writeTaskDocument } from "./reader-screen.js";
import { reopenApp } from "./server-screen.js";
import { showTaskView } from "./session-status-screen.js";

const PROMPT = "Fix the login form\n\nIt fails on Safari.";
const TITLE = "Fix the login form";
const BRANCH = "verdikt/fix-the-login-form";
const VIEW_URL = /\/tasks\/([0-9a-f-]{36})$/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

function withCreatedTask(
  use: (app: ElectronApplication, page: Page) => Promise<void>,
): Promise<void> {
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId } = await createTask(app, page, PROMPT);
      await showTaskView(page, TITLE);
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
      await expect(title(page)).toHaveText(TITLE);
      await expect(meta(page)).toContainText(BRANCH);
      await use(app, page);
    },
    { env: fakeClaude() },
  );
}

function taskRow(page: Page, name: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name, exact: true });
}

function title(page: Page): Locator {
  return page.getByRole("heading", { level: 1 });
}

function breadcrumb(page: Page): Locator {
  return page.getByRole("navigation", { name: "Breadcrumb" });
}

function meta(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function titleField(page: Page): Locator {
  return page.getByRole("textbox", { name: "Task title" });
}

async function openMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

test("a click on a task opens its view and unfolds it, the chevron only folds it, and the view meets WCAG 2.2 AA", async () => {
  await withCreatedTask(async (_app, page) => {
    const row = taskRow(page, TITLE);
    const opened = page.url();
    expect(opened).toMatch(VIEW_URL);
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(row).toHaveAttribute("aria-selected", "true");

    await row.locator("[data-chevron]").click();
    await expect(row).toHaveAttribute("aria-expanded", "false");
    expect(page.url()).toBe(opened);

    await expect(breadcrumb(page)).toHaveText(`platform/${TITLE}`);
    const separator = breadcrumb(page).getByText("/", { exact: true });
    await expect(separator).toHaveCSS("color", /\/ 0\.5\)$/u);
    for (const part of [breadcrumb(page).getByText("platform"), separator]) {
      await expect(part).toHaveCSS("line-height", "18.2px");
    }
    await expect(
      title(page).getByRole("button", { name: TITLE }),
    ).toHaveAttribute("title", "Click to rename");
    await expect(meta(page)).toContainText("platform");
    await expect(meta(page)).toContainText(BRANCH);
    await expect(taskPanel(page)).toBeVisible();

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
  });
});

async function hideRightPanel(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Hide right panel" }).click();
  await expect(taskPanel(page)).toHaveAttribute("inert");
}

function taskView(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function viewPosition(page: Page): Promise<number> {
  return taskView(page).evaluate((view) => Math.round(view.scrollTop));
}

async function scrollTaskView(page: Page, by: number): Promise<number> {
  await expect
    .poll(() =>
      taskView(page).evaluate((view) => view.scrollHeight - view.clientHeight),
    )
    .toBeGreaterThan(by);
  const box = await taskView(page).boundingBox();
  if (box === null) throw new Error("The task view is not on screen");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.wheel(0, by);
  let seen = -1;
  await expect
    .poll(async () => {
      const now = await viewPosition(page);
      const settled = now > 0 && now === seen;
      seen = now;
      return settled;
    })
    .toBe(true);
  return seen;
}

function writeNotes(taskFolder: string): void {
  for (let note = 1; note <= 40; note += 1) {
    writeTaskDocument(taskFolder, `note-${note}.md`, "# Note\n");
  }
}

test("the task view comes back where it was scrolled, from another task and after a relaunch", async () => {
  test.setTimeout(240_000);
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  const options = { env: fakeClaude(), home };
  let firstLeft = 0;
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        const first = await createTask(app, page, "First task");
        writeNotes(first.taskFolder);
        await showTaskView(page, "First task");
        firstLeft = await scrollTaskView(page, 480);

        const second = await createTask(app, page, "Second task", {
          repo: first.repo,
        });
        await showTaskView(page, "Second task");
        await expect.poll(() => viewPosition(page)).toBe(0);
        writeNotes(second.taskFolder);
        const secondLeft = await scrollTaskView(page, 240);
        await showTaskView(page, "First task");
        await expect.poll(() => viewPosition(page)).toBe(firstLeft);
        await showTaskView(page, "Second task");
        await expect.poll(() => viewPosition(page)).toBe(secondLeft);
        await page.goBack();
        await expect(title(page)).toHaveText("First task");
        await expect.poll(() => viewPosition(page)).toBe(firstLeft);
      },
      options,
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await showTaskView(page, "First task");
        await expect.poll(() => viewPosition(page)).toBe(firstLeft);
      },
      options,
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("the title renames from a click or the menu, Esc drops the change, and the new title shows in the sidebar and stays after a reload", async () => {
  await withCreatedTask(async (_app, page) => {
    const titleButton = title(page).getByRole("button", { name: TITLE });
    const read = await titleButton.boundingBox();
    await titleButton.click();
    await expect(titleField(page)).toBeFocused();
    const editing = await titleField(page).boundingBox();
    expect(read?.x).toBe(editing?.x);
    expect(read?.width).toBe(editing?.width);
    await titleField(page).fill("Dropped title");
    await page.keyboard.press("Escape");
    await expect(title(page)).toHaveText(TITLE);

    await title(page).getByRole("button", { name: TITLE }).click();
    await titleField(page).fill("  Fix Safari login  ");
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveText("Fix Safari login");
    await expect(breadcrumb(page)).toHaveText("platform/Fix Safari login");
    await expect(taskRow(page, "Fix Safari login")).toBeVisible();

    await openMenu(page);
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await expect(titleField(page)).toBeFocused();
    await titleField(page).fill("Fix the Safari login");
    await titleField(page).blur();
    await expect(title(page)).toHaveText("Fix the Safari login");

    await page.reload();
    await expect(title(page)).toHaveText("Fix the Safari login");
    await expect(taskRow(page, "Fix the Safari login")).toBeVisible();
  });
});

test("Copy branch name puts the branch on the clipboard and says so", async () => {
  await withCreatedTask(async (app, page) => {
    await openMenu(page);
    await page.getByRole("menuitem", { name: "Copy branch name" }).click();

    await expect(page.getByText("Branch name copied")).toBeVisible();
    await expect
      .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
      .toBe(BRANCH);
  });
});

test("the view lists task.md under the task's title, keeps the list layout in the URL after a reload, and both layouts meet WCAG 2.2 AA", async () => {
  await withCreatedTask(async (_app, page) => {
    const section = page.getByRole("region", { name: "Documents" });
    const items = page
      .getByRole("list", { name: "Documents" })
      .getByRole("listitem");
    await expect(items).toHaveCount(1);
    await expect(section.getByText("1", { exact: true })).toBeVisible();
    const prompt = items.first();
    await expect(prompt).toHaveAttribute("aria-posinset", "1");
    await expect(prompt.getByText(TITLE)).toHaveCount(1);
    await expect(prompt).toContainText("It fails on Safari.");
    await expect(prompt).toContainText("task.mdinitial prompt");
    await expect(prompt).toContainText("now");
    await expect(prompt.getByRole("img", { name: "Markdown" })).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    const layout = page.getByRole("group", { name: "Layout" });
    await layout.getByRole("link", { name: "List" }).click();
    await expect(page).toHaveURL(/\?view=list$/u);
    await expect(layout.getByRole("link", { name: "List" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(prompt).toContainText("task.md· initial prompt");
    await page.mouse.move(0, 0);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await page.reload();
    await expect(page).toHaveURL(/\?view=list$/u);
    await expect(prompt).toContainText("task.md· initial prompt");

    await layout.getByRole("link", { name: "Grid" }).click();
    await expect(page).toHaveURL(VIEW_URL);
    await expect(prompt).toContainText("task.mdinitial prompt");
  });
});

test("the layout toggle stays visible beside the sessions, panel closed or open, at 1280 and 1440 px wide", async () => {
  await withCreatedTask(async (_app, page) => {
    const sessions = page.getByRole("region", { name: "Sessions" });
    await expectLayoutUncovered(meta(page), sessions);
    await hideRightPanel(page);
    await expectLayoutUncovered(meta(page), sessions);

    await page
      .getByRole("list", { name: "Documents" })
      .getByRole("listitem")
      .filter({ hasText: "task.md" })
      .getByRole("link")
      .click();
    await expect(reader(page, "task.md")).toBeVisible();
    await expect(taskPanel(page)).toBeVisible();
    await expectLayoutUncovered(meta(page), sessions);

    await atWideWindow(page, () => expectLayoutUncovered(meta(page), sessions));
  });
});

test("the Documents and Sessions titles sit on the same line at 1440 px wide, once the right panel is hidden", async () => {
  await withCreatedTask(async (_app, page) => {
    await hideRightPanel(page);
    await atWideWindow(page, async () => {
      const top = (name: string) =>
        page
          .getByRole("heading", { level: 2, name, exact: true })
          .evaluate((heading) => heading.getBoundingClientRect().y);
      const sessions = await top("Sessions");
      const documents = await top("Documents");
      expect(Math.abs(documents - sessions)).toBeLessThan(1);
    });
  });
});

test("the view lists the task's sessions beside its documents, a session opens its own screen, New session opens New session, and the section meets WCAG 2.2 AA", async () => {
  await withCreatedTask(async (_app, page) => {
    const section = page.getByRole("region", { name: "Sessions" });
    await expect(section.getByText("1", { exact: true })).toBeVisible();
    const sessions = section.getByRole("list").getByRole("link");
    await expect(sessions).toHaveCount(1);
    await expect(sessions.first()).toContainText(TITLE);
    await expect(sessions.first()).toContainText(/^On/u);
    await expect(sessions.first()).toContainText("now");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await sessions.first().click();
    await expect(page).toHaveURL(
      /\/tasks\/[0-9a-f-]{36}\/sessions\/[0-9a-f-]{36}$/u,
    );
    await showTaskView(page, TITLE);
    await section.getByRole("link", { name: "New session" }).click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/new-session$/u);
    await expect(
      page.getByRole("heading", { level: 1, name: "New session" }).first(),
    ).toBeVisible();
  });
});

type Step = "beside" | "above, two columns" | "above, one column";

const CARD_GAP = 12;

type Box = { x: number; y: number; width: number; height: number };

type Layout = { sessions: Box; documents: Box; card: Box };

function layoutOf(page: Page): Promise<Layout | null> {
  return page.evaluate(() => {
    const box = (element: Element): Box => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const region = (name: string): Element | null =>
      [...document.querySelectorAll("section")].find(
        (section) => section.querySelector("h2")?.textContent === name,
      ) ?? null;
    const sessions = region("Sessions");
    const documents = region("Documents");
    const card = document.querySelector(
      '[role="list"][aria-label="Documents"] [role="listitem"]',
    );
    if (sessions === null || documents === null || card === null) return null;
    return {
      sessions: box(sessions),
      documents: box(documents),
      card: box(card),
    };
  });
}

async function settledLayout(page: Page, width: number): Promise<Layout> {
  await page.setViewportSize({ width, height: 820 });
  let last = "";
  let layout: Layout | null = null;
  await expect
    .poll(async () => {
      layout = await layoutOf(page);
      const now = JSON.stringify(layout);
      const settled = layout !== null && now === last;
      last = now;
      return settled && (await page.evaluate(() => window.innerWidth));
    })
    .toBe(width);
  if (layout === null) throw new Error(`no layout at ${width} px`);
  return layout;
}

async function stepAt(page: Page, width: number): Promise<Step> {
  const { sessions, documents, card } = await settledLayout(page, width);
  const columns = Math.round(
    (documents.width + CARD_GAP) / (card.width + CARD_GAP),
  );
  if (sessions.x >= documents.x + documents.width) {
    expect(
      columns,
      `documents beside the sessions at ${width} px`,
    ).toBeGreaterThanOrEqual(2);
    return "beside";
  }
  expect(
    sessions.y + sessions.height,
    `sessions above the documents at ${width} px`,
  ).toBeLessThanOrEqual(documents.y);
  expect(Math.round(sessions.width), `sessions width at ${width} px`).toBe(
    Math.round(documents.width),
  );
  return columns >= 2 ? "above, two columns" : "above, one column";
}

test("as the window narrows, the sessions move above the documents before the documents lose their second column", async () => {
  await withCreatedTask(async (_app, page) => {
    await hideRightPanel(page);
    const seen: Step[] = [];
    for (let width = 1440; width >= 560; width -= 40) {
      seen.push(await stepAt(page, width));
    }
    expect(seen[0]).toBe("beside");
    expect(seen.indexOf("beside")).toBeLessThan(
      seen.indexOf("above, two columns"),
    );
    expect(seen.indexOf("above, two columns")).toBeLessThan(
      seen.indexOf("above, one column"),
    );
  });
});
