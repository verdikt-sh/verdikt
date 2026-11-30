import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { withApp } from "./launch-app.js";
import { longTasksOf, recordLongTasks } from "./long-tasks.js";
import { mockupTasks } from "./mockup-tasks.js";
import { heading } from "./new-task-screen.js";
import { countCallbacks, rest } from "./rest-budget.js";
import type { ScriptRepo } from "./script-tasks.js";
import { startHookedSession, typeHook } from "./session-status-screen.js";
import { onOrOff, sidebarTaskRow } from "./sidebar-screen.js";

const MANY_TASKS = mockupTasks(5000);
const MOCKUP_TASKS = mockupTasks(60);
const ROW_HEIGHT = 28;
const OVERSCAN = 8;
const LAST_TASK = "Remove the legacy v1 endpoints (84)";
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const WORKING_TITLE = "Fix the login";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(page).toHaveURL(TASK_VIEW);
  await expect(tree(page)).toBeVisible();
  return page;
}

test("a sidebar of 5000 tasks mounts only the rows it shows, and scrolls to the end, its long tasks recorded", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const height = await tree(page).evaluate(
        (element) => element.clientHeight,
      );
      const bound = Math.ceil(height / ROW_HEIGHT) + 2 * OVERSCAN + 2;

      await expect(tree(page).getByRole("treeitem").first()).toBeVisible();
      const mounted = await tree(page).getByRole("treeitem").count();
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThanOrEqual(bound);

      expect(
        await page.evaluate(() =>
          PerformanceObserver.supportedEntryTypes.includes("longtask"),
        ),
      ).toBe(true);
      const durations = await tree(page).evaluate(
        (element) =>
          new Promise<number[]>((resolve) => {
            const entries: PerformanceEntry[] = [];
            const observer = new PerformanceObserver((list) => {
              entries.push(...list.getEntries());
            });
            observer.observe({ type: "longtask" });
            const step = element.clientHeight * 3;
            const scroll = (): void => {
              element.scrollTop += step;
              if (
                element.scrollTop + element.clientHeight <
                element.scrollHeight
              ) {
                requestAnimationFrame(scroll);
                return;
              }
              setTimeout(() => {
                observer.disconnect();
                resolve(entries.map((entry) => entry.duration));
              }, 500);
            };
            requestAnimationFrame(scroll);
          }),
      );

      recordLongTasks(
        "Sidebar of 5,000 tasks: scroll to the end",
        longTasksOf(durations),
      );
      await expect(
        tree(page).getByRole("treeitem", { name: onOrOff(LAST_TASK) }),
      ).toBeVisible();
      expect(
        await tree(page).getByRole("treeitem").count(),
      ).toBeLessThanOrEqual(bound);
    },
    { seed: MANY_TASKS },
  );
});

test("at rest nothing runs but the Working glyph of an open task", async () => {
  test.setTimeout(90_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      scratch.push(await startHookedSession(app, page, WORKING_TITLE));
      await typeHook(page, "UserPromptSubmit", { prompt: WORKING_TITLE });
      await page.addInitScript(countCallbacks);
      await page.reload();
      await expect(tree(page)).toBeVisible();
      const working = sidebarTaskRow(page, WORKING_TITLE);
      await working.locator("[data-chevron]").click();
      await expect(working).toHaveAttribute("aria-expanded", "false");
      await page.getByRole("link", { name: "New task" }).click();
      await expect(heading(page)).toBeVisible();
      await page.mouse.move(0, 0);
      expect(
        await page.evaluate(async () => {
          await new Promise((resolve) => {
            requestAnimationFrame(() => setTimeout(resolve, 0));
          });
          return (Reflect.get(window, "__callbackRuns") as { count: number })
            .count;
        }),
      ).toBeGreaterThanOrEqual(2);

      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });

      await working.click();
      await expect(
        page.getByRole("heading", { level: 1, name: WORKING_TITLE }),
      ).toBeVisible();
      await expect(
        tree(page).getByRole("img", { name: "Working" }),
      ).toBeVisible();
      await page.mouse.move(0, 0);

      const open = await rest(page);
      expect(open.callbacks).toBe(0);
      expect(open.animations).toBeGreaterThan(0);
      expect(open.glyphAnimations).toBe(open.animations);
    },
    { seed: MOCKUP_TASKS },
  );
});
