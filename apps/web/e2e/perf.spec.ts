import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";

const REPORT_DIR = resolve(import.meta.dirname, "../../../tmp");

const FIRST_CONTENTFUL_PAINT_BUDGET_MS = 1000;

async function firstContentfulPaint(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolveFcp) => {
        new PerformanceObserver((list) => {
          const entry = list.getEntriesByName("first-contentful-paint")[0];
          if (entry !== undefined) {
            resolveFcp(entry.startTime);
          }
        }).observe({ type: "paint", buffered: true });
      }),
  );
}

async function measure(page: Page) {
  await page.goto("/");
  await expect(page.getByText("No host connected")).toBeVisible();
  return {
    firstContentfulPaintMs: Math.round(await firstContentfulPaint(page)),
  };
}

const results: Record<string, Awaited<ReturnType<typeof measure>>> = {};

test.describe.configure({ mode: "serial" });

test.afterAll(() => {
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(
    resolve(REPORT_DIR, "perf.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
});

test("paints within budget on an unthrottled CPU", async ({ page }) => {
  const result = await measure(page);
  results.unthrottled = result;
  recordPerfFigure({
    name: "Web app: first contentful paint (one load)",
    value: result.firstContentfulPaintMs,
    budget: FIRST_CONTENTFUL_PAINT_BUDGET_MS,
  });
  test.info().annotations.push({
    type: "perf",
    description: JSON.stringify(result),
  });

  expect(result.firstContentfulPaintMs).toBeLessThan(
    FIRST_CONTENTFUL_PAINT_BUDGET_MS,
  );
});

test("paints within twice the budget with a 4x CPU slowdown", async ({
  page,
}) => {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const result = await measure(page);
  results.cpuThrottled4x = result;
  recordPerfFigure({
    name: "Web app: first contentful paint, 4x CPU slowdown (one load)",
    value: result.firstContentfulPaintMs,
    budget: FIRST_CONTENTFUL_PAINT_BUDGET_MS * 2,
  });
  test.info().annotations.push({
    type: "perf",
    description: JSON.stringify(result),
  });

  expect(result.firstContentfulPaintMs).toBeLessThan(
    FIRST_CONTENTFUL_PAINT_BUDGET_MS * 2,
  );
});
