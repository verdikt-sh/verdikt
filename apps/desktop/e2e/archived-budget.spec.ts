import { expect, type Locator, type Page, test } from "@playwright/test";

import { answeredAtLoad, hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import { mockupTasks } from "./mockup-tasks.js";

const MANY_ARCHIVES = mockupTasks(5000);
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const ROW_HEIGHT = 44;
const OVERSCAN = 8;

function archivedList(page: Page): Locator {
  return page.getByRole("list", { name: "Archived" });
}

function scrollToTheEnd(list: Locator): Promise<void> {
  return list.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        const step = element.clientHeight * 3;
        const scroll = (): void => {
          element.scrollTop += step;
          if (element.scrollTop + element.clientHeight < element.scrollHeight) {
            requestAnimationFrame(scroll);
            return;
          }
          setTimeout(resolve, 500);
        };
        requestAnimationFrame(scroll);
      }),
  );
}

test(
  "an Archived page of 5000 tasks reads them once, mounts only the rows it shows, and scrolls and filters, its long tasks recorded",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await watchHostCalls(app);
        await expect(page).toHaveURL(TASK_VIEW);
        await expect.poll(() => answeredAtLoad(page, ["task.list"])).toBe(true);
        expect(
          await page.evaluate(() =>
            PerformanceObserver.supportedEntryTypes.includes("longtask"),
          ),
        ).toBe(true);

        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Archived" })
          .click();
        const list = archivedList(page);
        await expect(list.getByRole("listitem").first()).toBeVisible();
        const height = await list.evaluate((element) => element.clientHeight);
        const bound = Math.ceil(height / ROW_HEIGHT) + 2 * OVERSCAN + 2;
        expect(await list.getByRole("listitem").count()).toBeLessThanOrEqual(
          bound,
        );

        await watchLongTasks(page);
        await scrollToTheEnd(list);
        expect(await list.getByRole("listitem").count()).toBeLessThanOrEqual(
          bound,
        );
        await page.getByRole("textbox", { name: "Search archived" }).press("r");
        await expect(page).toHaveURL(/archived\?aq=r$/u);
        await expect(list.getByRole("listitem").first()).toBeVisible();

        recordLongTasks(
          "Archived page of 5,000 tasks: scroll and filter",
          await longTasksSeen(page),
        );
        expect(
          (await hostCalls(page)).filter(
            (call) => call.procedure === "task.archived",
          ),
        ).toHaveLength(1);
      },
      { seed: MANY_ARCHIVES },
    );
  },
);
