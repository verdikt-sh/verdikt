import { randomUUID } from "node:crypto";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import { insightsRow } from "./server-screen.js";

const TASKS = 3000;
const SHOWN_AT_FIRST = 50;
const MOUNTED_AT_MOST = 100;
const TO_THE_END_PX = 200_000;
const FAST_FRAMES = 20;
const FAST_PX = 1500;
const WHEEL_PX = 1200;
const WHEELS = 100;

const IDS = Array.from({ length: TASKS }, () => randomUUID());

function scrollFast(page: Page): Promise<number> {
  return page.locator('[data-scroll-restoration-id="insights:costs"]').evaluate(
    (box, { frames, step }) =>
      new Promise<number>((resolve) => {
        let left = frames;
        const scroll = (): void => {
          if (left === 0) {
            resolve(box.scrollTop);
            return;
          }
          left -= 1;
          box.scrollTop += step;
          requestAnimationFrame(scroll);
        };
        box.scrollTop = 0;
        requestAnimationFrame(scroll);
      }),
    { frames: FAST_FRAMES, step: FAST_PX },
  );
}

function rows(page: Page): Locator {
  return page.getByRole("main", { name: "Insights" }).getByRole("row");
}

test("3,000 tasks in the costs mount only the rows in sight, down to the total, their long tasks recorded", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await insightsRow(page).click();
      const main = page.getByRole("main", { name: "Insights" });
      await expect(rows(page).nth(1)).toBeVisible();
      await rows(page).nth(1).hover();
      await page.mouse.wheel(0, TO_THE_END_PX);
      await main
        .getByRole("button", {
          name: `Show ${(TASKS - SHOWN_AT_FIRST).toLocaleString("en-US")} more`,
        })
        .click();
      await expect(
        main.getByRole("button", { name: /^Show .* more/u }),
      ).toHaveCount(0);

      await watchLongTasks(page);
      await page.mouse.wheel(0, -TO_THE_END_PX);
      await expect(
        main.getByRole("row", { name: /^Task 3000 /u }),
      ).toBeInViewport();
      let mounted = 0;
      for (let wheel = 0; wheel < WHEELS; wheel += 1) {
        await page.mouse.wheel(0, WHEEL_PX);
        mounted = Math.max(mounted, await rows(page).count());
      }
      recordLongTasks(
        "Costs of 3,000 tasks: scroll",
        await longTasksSeen(page),
      );
      expect(mounted).toBeLessThanOrEqual(MOUNTED_AT_MOST);

      await expect(main.getByRole("row", { name: /^Total/u })).toBeInViewport();
      await expect(
        main.getByRole("row", { name: "Task 1 ", exact: false }).last(),
      ).toBeInViewport();

      expect(await scrollFast(page)).toBe(FAST_FRAMES * FAST_PX);
    },
    {
      seed: IDS.map((id, index) => ({
        id,
        title: `Task ${String(index + 1)}`,
        archivedAt: new Date(),
      })),
      costs: {
        spent: IDS.map((taskId, index) => ({
          taskId,
          sessionId: randomUUID(),
          usd: 1 + index / 1000,
        })),
      },
    },
  );
});
