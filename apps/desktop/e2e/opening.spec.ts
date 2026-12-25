import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import {
  openNewTask,
  pressWithCommand,
  submitTask,
} from "./new-task-screen.js";
import { taskShell } from "./script-tasks.js";
import { showTaskView } from "./session-status-screen.js";

const APP_URL = "verdikt-app://app/";
const NEW_TASK_SEEN = "__verdiktNewTaskSeen";
const MOCKUP_TASKS = mockupTasks(60);
const PINNED_FIRST_VIEW = `${APP_URL}tasks/00000000-0000-4000-8000-000000000000`;
const GONE = "0190a4c0-0000-7000-8000-0000000000ff";

test.afterEach(() => {
  cleanCreatedTasks();
});

function watchForNewTask(record: string): void {
  Reflect.set(window, record, false);
  new MutationObserver(() => {
    if (document.body.textContent.includes("What are we working on?")) {
      Reflect.set(window, record, true);
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
}

async function openWatchedApp(app: ElectronApplication): Promise<Page> {
  await app.context().addInitScript(watchForNewTask, NEW_TASK_SEEN);
  const page = await app.firstWindow();
  const watching = await page.evaluate(
    (name) => Reflect.has(window, name),
    NEW_TASK_SEEN,
  );
  if (!watching) {
    await page.goto(APP_URL);
  }
  return page;
}

function newTaskSeen(page: Page): Promise<boolean> {
  return page.evaluate(
    (record) => Reflect.get(window, record) === true,
    NEW_TASK_SEEN,
  );
}

function taskView(taskId: string): string {
  return `${APP_URL}tasks/${taskId}`;
}

async function openSettings(app: ElectronApplication, page: Page) {
  await pressWithCommand(app, ",");
  await expect(page).toHaveURL(/\/settings\//u);
}

test("a relaunch opens straight on the task view of the task looked at last, and leaving Settings goes back to the task it was opened from", async () => {
  const userData = test.info().outputPath("user-data");
  const looked = await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    const first = await createTask(app, page, "Fix the login");
    await openNewTask(app, page);
    await submitTask(page, "Speed up the build");
    await expect(taskShell(page)).toBeVisible();

    await showTaskView(page, "Fix the login");
    await expect(page).toHaveURL(taskView(first.taskId));
    return first.taskId;
  });

  await withApp(userData, async (app) => {
    const page = await openWatchedApp(app);

    await expect(page).toHaveURL(taskView(looked));
    await expect(
      page.getByRole("heading", { level: 1, name: "Fix the login" }),
    ).toBeVisible();
    expect(await newTaskSeen(page)).toBe(false);

    await openSettings(app, page);
    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(page).toHaveURL(taskView(looked));

    await showTaskView(page, "Speed up the build");
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
    const other = page.url();
    expect(other).not.toBe(taskView(looked));
    await openSettings(app, page);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(other);
  });
});

test("with tasks, the app opens on the first task of the sidebar when the task looked at last is gone", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(PINNED_FIRST_VIEW);
      await page.evaluate((taskId) => {
        localStorage.setItem("verdikt:last-task", taskId);
      }, GONE);

      await page.goto(APP_URL);

      await expect(page).toHaveURL(PINNED_FIRST_VIEW);
    },
    { seed: MOCKUP_TASKS },
  );
});
