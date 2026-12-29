import { expect, type Page, test } from "@playwright/test";

import { watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";

const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const ARCHIVES = mockupTasks(5);
const ARCHIVED_READ = "task.archived";
const REVEAL_DELAY_MS = 300;
const SAMPLING_FRAME_MS = 1000 / 60;
const EARLIEST_REVEAL_MS = REVEAL_DELAY_MS - SAMPLING_FRAME_MS;
const SLOW_ANSWER_MS = 1500;
const QUICK_ANSWER_MS = 120;
const SAMPLES = "__verdiktLoadingSamples";

type Sample = { sinceMountMs: number; opacity: number };

function watchTheIndicator(page: Page): Promise<void> {
  return page.evaluate((record) => {
    const recorded: Sample[] = [];
    Reflect.set(window, record, recorded);
    let shown: { element: Element; at: number } | null = null;
    const sample = (): void => {
      const element = document.querySelector(
        'main[aria-label="Archived"] [role="status"][aria-label="Loading"]',
      );
      if (element !== null) {
        if (shown?.element !== element) {
          shown = { element, at: performance.now() };
        }
        recorded.push({
          sinceMountMs: performance.now() - shown.at,
          opacity: Number(getComputedStyle(element).opacity),
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, SAMPLES);
}

function samples(page: Page): Promise<Sample[]> {
  return page.evaluate(
    (record) => Reflect.get(window, record) as Sample[],
    SAMPLES,
  );
}

async function openArchived(page: Page): Promise<void> {
  await expect(page).toHaveURL(TASK_VIEW);
  await watchTheIndicator(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
}

function archivedList(page: Page) {
  return page.getByRole("list", { name: "Archived" });
}

test("a slow read shows the loading indicator only once it has waited 300 ms", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app, {
        slow: { [ARCHIVED_READ]: SLOW_ANSWER_MS },
      });
      await openArchived(page);

      await expect(archivedList(page)).toBeVisible({
        timeout: SLOW_ANSWER_MS + 15_000,
      });
      const seen = await samples(page);
      expect(seen.length).toBeGreaterThan(0);
      expect(
        seen.filter(
          (each) => each.sinceMountMs < EARLIEST_REVEAL_MS && each.opacity > 0,
        ),
      ).toEqual([]);
      expect(Math.max(...seen.map((each) => each.opacity))).toBe(1);
      expect(
        Math.min(
          ...seen
            .filter((each) => each.opacity > 0)
            .map((each) => each.sinceMountMs),
        ),
      ).toBeGreaterThanOrEqual(EARLIEST_REVEAL_MS);
    },
    { seed: ARCHIVES },
  );
});

test(
  "a read answered under 300 ms never shows the loading indicator",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await watchHostCalls(app, {
          slow: { [ARCHIVED_READ]: QUICK_ANSWER_MS },
        });
        await openArchived(page);

        await expect(archivedList(page)).toBeVisible();
        const seen = await samples(page);
        expect(seen.filter((each) => each.opacity > 0)).toEqual([]);
        expect(
          Math.max(0, ...seen.map((each) => each.sinceMountMs)),
        ).toBeLessThan(REVEAL_DELAY_MS);
      },
      { seed: ARCHIVES },
    );
  },
);
