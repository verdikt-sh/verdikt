import { randomUUID } from "node:crypto";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import type { ScriptRepo } from "./script-tasks.js";
import { APP_URL } from "./server-screen.js";
import { sessionRow } from "./session-screen.js";
import {
  glyphOf,
  startHookedSession,
  typeHook,
} from "./session-status-screen.js";
import { onOrOff, withoutWaiting } from "./sidebar-screen.js";

const MOCKUP_TASKS = mockupTasks(60);

const PINNED_FIRST = "Rate limiting on the public API";
const TASKS_FIRST = "Fix the double charge on billing webhooks";
const PINNED_FIRST_VIEW = /\/tasks\/00000000-0000-4000-8000-000000000000$/u;
const WIDGET_VIEW = /\/tasks\/00000000-0000-4000-8000-000000000002$/u;
const PINNED_FIRST_SESSION =
  /\/tasks\/00000000-0000-4000-8000-000000000000\/sessions\/[^/]+$/u;
const PINNED_FIRST_NEW_SESSION =
  /\/tasks\/00000000-0000-4000-8000-000000000000\/new-session$/u;
const WORKING_TITLE = "Fix the login";
const SECTION_HEAD = 10;
const NEEDS_YOU = /^\d+ sessions? needs? you$/u;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function off(title: string): string {
  return `${title}, off`;
}

function paused(title: string): string {
  return `${title}, paused`;
}

function withMockupTasks(
  use: (app: ElectronApplication) => Promise<void>,
): Promise<void> {
  return withApp(test.info().outputPath("user-data"), use, {
    seed: MOCKUP_TASKS,
  });
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(page).toHaveURL(PINNED_FIRST_VIEW);
  await expect(tree(page)).toBeVisible();
  return page;
}

function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function item(page: Page, name: string): Locator {
  return tree(page).getByRole("treeitem", { name: onOrOff(name) });
}

function chevron(row: Locator): Locator {
  return row.locator("[data-chevron]");
}

function isUnderPointer(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return hit !== null && element.contains(hit);
  });
}

async function activeRow(page: Page): Promise<string | null> {
  const id = await tree(page).getAttribute("aria-activedescendant");
  if (id === null) return null;
  const name = await page.locator(`[id="${id}"]`).getAttribute("aria-label");
  return name === null ? null : withoutWaiting(name);
}

async function sectionOrder(page: Page): Promise<string[]> {
  const order = await tree(page)
    .getByRole("treeitem")
    .evaluateAll((rows) =>
      rows
        .filter((row) => row.getAttribute("aria-level") === "1")
        .map(
          (row) =>
            `${row.getAttribute("aria-posinset")}/${row.getAttribute("aria-setsize")} ${row.getAttribute("aria-label")}`,
        ),
    );
  return order.map((name) => withoutWaiting(name));
}

test("opens on the first task of a tree of pinned tasks then the others, each row placed in its set", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);

    await expect(tree(page).getByText("Pinned", { exact: true })).toBeVisible();
    await expect(tree(page).getByText("Tasks", { exact: true })).toBeVisible();
    const order = await sectionOrder(page);
    expect(order.slice(0, 5)).toEqual([
      `1/3 ${paused(PINNED_FIRST)}`,
      `2/3 ${paused("Widget dark mode")}`,
      `3/3 ${paused("Embed snippet loads twice on SPA pages")}`,
      `1/57 ${paused(TASKS_FIRST)}`,
      `2/57 ${paused("Migrate cron jobs to the queue")}`,
    ]);
    await expect(item(page, PINNED_FIRST)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(item(page, PINNED_FIRST)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await activeRow(page)).toBe(paused(PINNED_FIRST));
    await expect(
      page.getByRole("heading", { level: 1, name: PINNED_FIRST }),
    ).toBeVisible();
  });
});

test("a click opens, selects and expands a task, a click opens a session, and the chevron only folds: the selection leaves the session for its task, the session stays open", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const task = item(page, PINNED_FIRST);

    await task.click();
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
    await expect(
      page.getByRole("heading", { level: 1, name: PINNED_FIRST }),
    ).toBeVisible();
    await expect(task).toHaveAttribute("aria-selected", "true");
    await expect(task).toHaveAttribute("aria-expanded", "true");
    const session = item(page, "Implement the middleware");
    await expect(session).toHaveAttribute("aria-level", "2");
    await expect(session).toHaveAttribute("aria-setsize", "4");
    await expect(session).toHaveAttribute("aria-posinset", "1");
    await expect(
      item(page, "Explore the current flow").first(),
    ).toHaveAttribute("aria-posinset", "3");
    const newSession = item(page, "New session");
    await expect(newSession).toHaveAttribute("aria-level", "2");
    await expect(newSession).toHaveAttribute("aria-posinset", "4");

    await chevron(task).click();
    await expect(task).toHaveAttribute("aria-expanded", "false");
    await expect(task).toHaveAttribute("aria-selected", "true");
    await expect(session).toHaveCount(0);

    await chevron(task).click();
    await expect(task).toHaveAttribute("aria-expanded", "true");
    await session.click();
    await expect(page).toHaveURL(PINNED_FIRST_SESSION);
    await expect(session).toHaveAttribute("aria-selected", "true");
    await expect(task).toHaveAttribute("aria-selected", "false");
    expect(await activeRow(page)).toBe(off("Implement the middleware"));

    await chevron(task).click();
    await expect(task).toHaveAttribute("aria-expanded", "false");
    await expect(task).toHaveAttribute("aria-selected", "true");
    expect(await activeRow(page)).toBe(paused(PINNED_FIRST));
    await expect(page).toHaveURL(PINNED_FIRST_SESSION);

    await chevron(task).click();
    await newSession.click();
    await expect(page).toHaveURL(PINNED_FIRST_NEW_SESSION);
    await expect(newSession).toHaveAttribute("aria-selected", "false");
    await expect(task).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => activeRow(page)).toBeNull();
  });
});

test("a task opens again on the session it was last on, and on its view when it was last there", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const task = item(page, PINNED_FIRST);

    await task.click();
    await item(page, "Implement the middleware").click();
    await expect(page).toHaveURL(PINNED_FIRST_SESSION);
    const session = page.url();
    await item(page, TASKS_FIRST).click();
    await expect(page).not.toHaveURL(PINNED_FIRST_SESSION);
    await task.click();
    await expect(page).toHaveURL(session);

    await page.getByTitle(`Open the task: ${PINNED_FIRST}`).click();
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
    await item(page, TASKS_FIRST).click();
    await expect(page).not.toHaveURL(PINNED_FIRST_VIEW);
    await task.click();
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
  });
});

test("the arrows move the selection without opening a task, Enter opens it on the session it was last on, and the arrows unfold a task and fold it back from a session", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    await tree(page).focus();
    await expect.poll(() => activeRow(page)).toBe(paused(PINNED_FIRST));

    await page.keyboard.press("ArrowDown");
    await expect.poll(() => activeRow(page)).toBe(paused("Widget dark mode"));
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
    await expect(item(page, PINNED_FIRST)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(WIDGET_VIEW);
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => activeRow(page)).toBe(paused(PINNED_FIRST));
    await expect(page).toHaveURL(WIDGET_VIEW);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
    await expect(tree(page)).toBeFocused();

    await page.keyboard.press("ArrowRight");
    await expect(item(page, PINNED_FIRST)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await page.keyboard.press("ArrowDown");
    await expect
      .poll(() => activeRow(page))
      .toBe(off("Implement the middleware"));
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);

    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => activeRow(page)).toBe(paused(PINNED_FIRST));
    await expect(item(page, PINNED_FIRST)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(tree(page)).toBeFocused();

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect
      .poll(() => activeRow(page))
      .toBe(off("Implement the middleware"));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(PINNED_FIRST_SESSION);
    const session = page.url();
    await tree(page).focus();
    await expect(async () => {
      const onTask = onOrOff(PINNED_FIRST).test((await activeRow(page)) ?? "");
      const folded =
        (await item(page, PINNED_FIRST).getAttribute("aria-expanded")) ===
        "false";
      if (!onTask || !folded) await page.keyboard.press("ArrowLeft");
      expect(await activeRow(page)).toMatch(onOrOff(PINNED_FIRST));
      await expect(item(page, PINNED_FIRST)).toHaveAttribute(
        "aria-expanded",
        "false",
        { timeout: 1000 },
      );
    }).toPass();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => activeRow(page)).toBe(paused("Widget dark mode"));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(WIDGET_VIEW);
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => activeRow(page)).toMatch(onOrOff(PINNED_FIRST));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(session);
  });
});

test("an unread session is in semibold and a task that needs the user has its named pill", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const task = item(page, PINNED_FIRST);
    const needsYou = task.getByRole("img", { name: NEEDS_YOU });

    await expect(needsYou).toBeVisible();
    expect(await isUnderPointer(needsYou)).toBe(true);
    expect(await isUnderPointer(chevron(task))).toBe(true);
    await expect(
      item(page, "Widget dark mode").getByRole("img", { name: NEEDS_YOU }),
    ).toBeVisible();
    await expect(
      item(page, "Embed snippet loads twice on SPA pages").getByRole("img", {
        name: NEEDS_YOU,
      }),
    ).toBeVisible();
    await expect(
      item(page, "Migrate cron jobs to the queue").getByRole("img"),
    ).toHaveCount(0);

    await task.click();
    const unread = item(page, "Rate limit options");
    await expect(unread.getByRole("img", { name: "Unread" })).toBeVisible();
    await expect(unread.getByText("Rate limit options")).toHaveCSS(
      "font-weight",
      "600",
    );
    await expect(
      item(page, "Implement the middleware").getByText(
        "Implement the middleware",
      ),
    ).toHaveCSS("font-weight", "400");
  });
});

test("the Working glyph waves its dots, and under reduced motion stops them and beats slowly", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, WORKING_TITLE));
    await typeHook(page, "UserPromptSubmit", { prompt: WORKING_TITLE });
    const working = glyphOf(sessionRow(page, WORKING_TITLE));
    await expect(working).toHaveAccessibleName("Working");
    const glyph = working.locator("svg");
    const dot = glyph.locator("circle").first();

    await expect(dot).toHaveCSS("animation-name", "glyph-wave");
    await expect(dot).toHaveCSS("animation-iteration-count", "infinite");
    await expect(glyph).toHaveCSS("animation-name", "none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(dot).toHaveCSS("animation-iteration-count", "1");
    await expect(glyph).toHaveCSS("animation-name", "pulse");
    await expect(glyph).toHaveCSS("animation-iteration-count", "infinite");
  });
});

test("a task dragged before another of its section stays there after a reload, and not into the other section", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const moved = "Console i18n cleanup";

    await item(page, moved).dragTo(item(page, TASKS_FIRST), {
      targetPosition: { x: 40, y: 4 },
    });
    await expect
      .poll(async () => (await sectionOrder(page)).slice(3, 6))
      .toEqual([
        `1/57 ${paused(moved)}`,
        `2/57 ${paused(TASKS_FIRST)}`,
        `3/57 ${paused("Migrate cron jobs to the queue")}`,
      ]);

    await page.reload();
    await expect(tree(page)).toBeVisible();
    await expect
      .poll(async () => (await sectionOrder(page)).slice(3, 4))
      .toEqual([`1/57 ${paused(moved)}`]);

    const before = (await sectionOrder(page)).slice(0, SECTION_HEAD);
    await item(page, moved).dragTo(item(page, "Widget dark mode"), {
      targetPosition: { x: 40, y: 4 },
    });
    await item(page, TASKS_FIRST).dragTo(item(page, PINNED_FIRST), {
      targetPosition: { x: 40, y: 4 },
    });
    expect((await sectionOrder(page)).slice(0, SECTION_HEAD)).toEqual(before);
  });
});

test("solo mode leaves Board and Copy link out of the page", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    await item(page, PINNED_FIRST).click();

    await expect(page.getByText("Board", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Copy link", { exact: true })).toHaveCount(0);
    expect(await page.content()).not.toMatch(/\bBoard\b|Copy link/);
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveText(
      "New taskArchivedFlows",
    );
  });
});

test("solo mode renders not found at the Board's addresses", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);

    for (const address of ["board", `board/tasks/${randomUUID()}`]) {
      await page.goto(`${APP_URL}${address}`);
      await expect(page.getByText("Page not found")).toBeVisible();
      await expect(page.getByRole("main", { name: "Board" })).toHaveCount(0);
    }
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`the sidebar meets WCAG 2.2 AA in the ${theme} theme, tree folded then expanded`, async () => {
    await withMockupTasks(async (app) => {
      const page = await openApp(app);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /dark/ : /^(?!.*dark)/,
      );

      await expectNoAccessibilityViolations(page, { electron: true });

      await item(page, PINNED_FIRST).click();
      await item(page, "Widget dark mode").click();
      await expect(item(page, "Rate limit options")).toBeVisible();
      await expect(item(page, "New session")).toHaveCount(2);
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });
}
