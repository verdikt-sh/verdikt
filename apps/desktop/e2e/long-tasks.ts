import { expect, type Page } from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";

export type LongTasks = { count: number; longestMs: number };

const RECORD = "__verdiktLongTasks";
const DELIVERY_MS = 500;

export function longTasksOf(durations: readonly number[]): LongTasks {
  return { count: durations.length, longestMs: Math.max(0, ...durations) };
}

export async function watchLongTasks(page: Page): Promise<void> {
  await page.evaluate((record) => {
    const entries: PerformanceEntry[] = [];
    Reflect.set(window, record, entries);
    new PerformanceObserver((list) => {
      entries.push(...list.getEntries());
    }).observe({ type: "longtask" });
  }, RECORD);
}

export async function longTasksSeen(page: Page): Promise<LongTasks> {
  const durations = await page.evaluate(
    ({ record, delivery }) =>
      new Promise<number[]>((resolve) => {
        setTimeout(() => {
          const entries = Reflect.get(window, record) as PerformanceEntry[];
          resolve(entries.map((entry) => entry.duration));
        }, delivery);
      }),
    { record: RECORD, delivery: DELIVERY_MS },
  );
  return longTasksOf(durations);
}

export function recordLongTasks(during: string, seen: LongTasks): void {
  recordPerfFigure({
    name: `${during}: long tasks (count)`,
    value: seen.count,
    unit: "long tasks",
  });
  recordPerfFigure({
    name: `${during}: longest long task (max, 0 when none)`,
    value: seen.longestMs,
  });
  expect(Number.isInteger(seen.count)).toBe(true);
  expect(seen.count).toBeGreaterThanOrEqual(0);
  expect(seen.longestMs).toBeGreaterThanOrEqual(0);
  expect(seen.longestMs).toBeLessThan(Number.POSITIVE_INFINITY);
}
