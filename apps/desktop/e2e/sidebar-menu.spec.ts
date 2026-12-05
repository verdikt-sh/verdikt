import { rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, shortcut } from "./key-events.js";
import { MACOS_TAG, withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import type { ScriptRepo } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { sessionRow, sessionTerminal } from "./session-screen.js";
import {
  glyphOf,
  markUnreadItem,
  startHookedSession,
} from "./session-status-screen.js";
import { onOrOff, sidebarTaskRow, withoutWaiting } from "./sidebar-screen.js";

const MOCKUP_TASKS = mockupTasks(60);

const PINNED_FIRST = "Rate limiting on the public API";
const TASKS_FIRST = "Fix the double charge on billing webhooks";
const CRON = "Migrate cron jobs to the queue";
const PINNED_FIRST_VIEW = /\/tasks\/00000000-0000-4000-8000-000000000000$/u;
const TASKS_FIRST_VIEW = /\/tasks\/00000000-0000-4000-8000-000000000001$/u;
const PINNED_TITLE = "Keep this task pinned";
const SESSION_TITLE = "Fix the login";
const TURNED_TITLE = "Turn this task off and on";
const PAUSED_MENU = [
  "Resume",
  "Turn off",
  "Pin",
  "Rename",
  "Mark comments as read",
  "Archive",
];

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  cleanCreatedTasks();
});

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
  return tree(page).getByRole("treeitem", { level: 1, name: onOrOff(name) });
}

function pausedName(title: string): string {
  return `${title}, paused`;
}

function rowMenu(page: Page): Locator {
  return page.getByRole("menu");
}

function menuItem(page: Page, name: string): Locator {
  return rowMenu(page).getByRole("menuitem", { name, exact: true });
}

async function expectMenuItems(page: Page, items: string[]): Promise<void> {
  await expect(rowMenu(page).getByRole("menuitem")).toHaveText(items);
}

async function sectionOrder(page: Page): Promise<string[]> {
  const order = await tree(page)
    .getByRole("treeitem", { level: 1 })
    .evaluateAll((rows) =>
      rows.map(
        (row) =>
          `${row.getAttribute("aria-posinset")}/${row.getAttribute("aria-setsize")} ${row.getAttribute("aria-label")}`,
      ),
    );
  return order.map((name) => withoutWaiting(name));
}

function pressCommandDigit(
  app: ElectronApplication,
  digit: string,
): Promise<void> {
  return sendKeys(app, shortcut("go-to-task", Number(digit) - 1));
}

async function activeRow(page: Page): Promise<string | null> {
  const id = await tree(page).getAttribute("aria-activedescendant");
  if (id === null) return null;
  const name = await page.locator(`[id="${id}"]`).getAttribute("aria-label");
  return name === null ? null : withoutWaiting(name);
}

async function expectSelectionKept(page: Page): Promise<void> {
  await expect(page).toHaveURL(PINNED_FIRST_VIEW);
  expect(await activeRow(page)).toBe(pausedName(PINNED_FIRST));
}

test("a right click opens a task's menu at the pointer, without selecting the row or leaving the page", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const row = item(page, TASKS_FIRST);

    await row.click({ button: "right", position: { x: 60, y: 10 } });

    await expect(rowMenu(page)).toBeVisible();
    await expectMenuItems(page, PAUSED_MENU);
    await expect(row).toHaveAttribute("data-menu", "true");
    await expect(row).toHaveAttribute("aria-selected", "false");
    await expectSelectionKept(page);
    const rowBox = await row.boundingBox();
    await expect
      .poll(async () => {
        const menuBox = await rowMenu(page).boundingBox();
        return [
          Math.round((menuBox?.x ?? 0) - (rowBox?.x ?? 0)),
          Math.round((menuBox?.y ?? 0) - (rowBox?.y ?? 0)),
        ];
      })
      .toEqual([60, 14]);
  });
});

test("a row's menu writes its entries at the size of the rows, not larger", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const row = item(page, TASKS_FIRST);

    await row.click({ button: "right", position: { x: 60, y: 10 } });

    await expect(menuItem(page, "Rename")).toHaveCSS("font-size", "13px");
    await expect(row.getByText(TASKS_FIRST)).toHaveCSS("font-size", "13px");
  });
});

test(
  "a Control click opens the menu too, without selecting the row",
  { tag: MACOS_TAG },
  async () => {
    test.skip(
      process.platform !== "darwin",
      "a Control click is the secondary click on macOS alone",
    );
    await withMockupTasks(async (app) => {
      const page = await openApp(app);
      const row = item(page, TASKS_FIRST);

      await row.click({ modifiers: ["Control"] });

      await expect(rowMenu(page)).toBeVisible();
      await expect(row).toHaveAttribute("aria-selected", "false");
      await expectSelectionKept(page);
    });
  },
);

test("a right click on another row moves the menu there, and Escape closes it with nothing changed", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    await item(page, TASKS_FIRST).click({ button: "right" });
    await expect(rowMenu(page)).toBeVisible();

    await item(page, CRON).click({ button: "right" });

    await expect(item(page, CRON)).toHaveAttribute("data-menu", "true");
    await expect(item(page, TASKS_FIRST)).not.toHaveAttribute("data-menu");
    await expect(rowMenu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rowMenu(page)).toHaveCount(0);
    await expect(item(page, CRON)).not.toHaveAttribute("data-menu");
    await expectSelectionKept(page);
  });
});

test("no menu opens on a section label", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);

    await tree(page).getByText("Pinned", { exact: true }).click({
      button: "right",
    });

    await expect(rowMenu(page)).toHaveCount(0);
  });
});

test("Turn off and Turn on from the menu dim the task and bring it back, where the user is", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await createTask(app, page, TURNED_TITLE);
    const url = page.url();
    const on = tree(page).getByRole("treeitem", {
      level: 1,
      name: TURNED_TITLE,
      exact: true,
    });
    await expect(on).toBeVisible();

    await on.click({ button: "right" });
    await menuItem(page, "Turn off").click();

    const turnedOff = tree(page).getByRole("treeitem", {
      level: 1,
      name: `${TURNED_TITLE}, off`,
      exact: true,
    });
    await expect(turnedOff).toHaveAttribute("data-off", "true");
    expect(page.url()).toBe(url);

    await turnedOff.click({ button: "right" });
    await expectMenuItems(page, [
      "Turn on",
      "Pin",
      "Rename",
      "Mark comments as read",
      "Archive",
    ]);
    await menuItem(page, "Turn on").click();

    await expect(on).not.toHaveAttribute("data-off");
    expect(page.url()).toBe(url);
  });
});

test("Pin moves a task to Pinned where its place puts it, Unpin gives it back to Tasks, and ⌘1–9 follow", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);

    await item(page, TASKS_FIRST).click({ button: "right" });
    await menuItem(page, "Pin").click();

    await expect
      .poll(async () => (await sectionOrder(page)).slice(0, 5))
      .toEqual([
        `1/4 ${pausedName(PINNED_FIRST)}`,
        `2/4 ${pausedName(TASKS_FIRST)}`,
        `3/4 ${pausedName("Widget dark mode")}`,
        `4/4 ${pausedName("Embed snippet loads twice on SPA pages")}`,
        `1/56 ${pausedName(CRON)}`,
      ]);
    await expectSelectionKept(page);
    await pressCommandDigit(app, "2");
    await expect(page).toHaveURL(TASKS_FIRST_VIEW);

    await item(page, PINNED_FIRST).click({ button: "right" });
    await expectMenuItems(page, [
      "Resume",
      "Turn off",
      "Unpin",
      "Rename",
      "Mark comments as read",
      "Archive",
    ]);
    await menuItem(page, "Unpin").click();

    await expect
      .poll(async () => (await sectionOrder(page)).slice(0, 5))
      .toEqual([
        `1/3 ${pausedName(TASKS_FIRST)}`,
        `2/3 ${pausedName("Widget dark mode")}`,
        `3/3 ${pausedName("Embed snippet loads twice on SPA pages")}`,
        `1/57 ${pausedName(PINNED_FIRST)}`,
        `2/57 ${pausedName(CRON)}`,
      ]);
    await pressCommandDigit(app, "4");
    await expect(page).toHaveURL(PINNED_FIRST_VIEW);
  });
});

test("a pinned task is still pinned after a relaunch of the app", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await createTask(app, page, PINNED_TITLE);
        await expect(item(page, PINNED_TITLE)).toBeVisible();

        await item(page, PINNED_TITLE).click({ button: "right" });
        await menuItem(page, "Pin").click();

        await expect(
          tree(page).getByText("Pinned", { exact: true }),
        ).toBeVisible();
        await expect
          .poll(() => sectionOrder(page))
          .toEqual([`1/1 ${PINNED_TITLE}`]);
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(
          tree(page).getByText("Pinned", { exact: true }),
        ).toBeVisible();
        await expect
          .poll(() => sectionOrder(page))
          .toEqual([`1/1 ${PINNED_TITLE}, paused`]);
        await sidebarTaskRow(page, PINNED_TITLE).click({ button: "right" });
        await expectMenuItems(page, [
          "Resume",
          "Turn off",
          "Unpin",
          "Rename",
          "Mark comments as read",
          "Archive",
        ]);
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("Rename opens a task's field in its row, and the new title stays after a reload", async () => {
  await withMockupTasks(async (app) => {
    const page = await openApp(app);
    const field = page.getByRole("textbox", { name: "Task title" });

    await item(page, CRON).click({ button: "right" });
    await menuItem(page, "Rename").click();

    await expect(field).toBeFocused();
    await expect(field).toHaveValue(CRON);
    await field.fill("Move the cron jobs");
    await page.keyboard.press("Enter");

    await expect(field).toHaveCount(0);
    await expect(item(page, "Move the cron jobs")).toBeVisible();
    await expectSelectionKept(page);

    await item(page, "Move the cron jobs").click({ button: "right" });
    await menuItem(page, "Rename").click();
    await field.fill("Something else");
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);

    await page.reload();
    await expect(item(page, "Move the cron jobs")).toBeVisible();
  });
});

test("a session's menu turns it off, and closing it gives the keyboard back to the terminal", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, SESSION_TITLE));
    const typing = sessionTerminal(page).locator(".xterm-helper-textarea");
    await expect(typing).toBeFocused();
    const url = page.url();

    await sessionRow(page, SESSION_TITLE).click({ button: "right" });
    await expect(rowMenu(page)).toBeVisible();
    await expectMenuItems(page, [
      "Turn off",
      "Rename",
      "Mark as unreadU",
      "Archive session",
    ]);
    await page.keyboard.press("Escape");

    await expect(rowMenu(page)).toHaveCount(0);
    await expect(typing).toBeFocused();

    await sessionRow(page, SESSION_TITLE).click({ button: "right" });
    await menuItem(page, "Turn off").click();

    await expect(sessionRow(page, `${SESSION_TITLE}, off`)).toBeVisible();
    expect(page.url()).toBe(url);
  });
});

test("a session that is off can be marked Unread from its menu", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, SESSION_TITLE));
    const off = sessionRow(page, `${SESSION_TITLE}, off`);
    await sessionRow(page, SESSION_TITLE).click({ button: "right" });
    await menuItem(page, "Turn off").click();
    await expect(off).toBeVisible();

    await off.click({ button: "right" });
    await markUnreadItem(page).click();

    await expect(glyphOf(off)).toHaveAccessibleName("Unread");
    await off.click({ button: "right" });
    await expect(markUnreadItem(page)).toBeDisabled();
  });
});
