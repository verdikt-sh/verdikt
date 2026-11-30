import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { answeredAtLoad, hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import { openOrganization } from "./server-screen.js";
import { sidebarTaskRow } from "./sidebar-screen.js";

const MOCKUP_TASKS = mockupTasks(60);
const FIRST = "Rate limiting on the public API";
const SECOND = "Widget dark mode";
const SWITCHES = 20;
const SHOWN_TIMEOUT_MS = 5000;
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const CALLS_SETTLE_MS = 1000;
const HOVER_MS = 800;

function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return (
    sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ??
    Number.POSITIVE_INFINITY
  );
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(page).toHaveURL(TASK_VIEW);
  await expect(page.getByRole("tree", { name: "Tasks" })).toBeVisible();
  return page;
}

async function switchSeries(page: Page, titles: string[]): Promise<number[]> {
  return page.evaluate(
    async ({ names, timeoutMs }) => {
      const shows = (name: string): boolean =>
        [...document.querySelectorAll("h1")].some(
          (heading) => heading.textContent.trim() === name,
        );
      const switchTo = (name: string) =>
        new Promise<number>((resolve, reject) => {
          const row = [
            ...document.querySelectorAll('[role="treeitem"][aria-level="1"]'),
          ].find((item) => item.getAttribute("aria-label")?.startsWith(name));
          const link = row?.querySelector("a");
          if (link === null || link === undefined) {
            reject(new Error(`no task row named ${name}`));
            return;
          }
          const since = performance.now();
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(new Error(`${name} was not shown`));
          }, timeoutMs);
          const observer = new MutationObserver(() => {
            if (!shows(name)) return;
            observer.disconnect();
            clearTimeout(timer);
            requestAnimationFrame(() => {
              resolve(performance.now() - since);
            });
          });
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
          });
          link.click();
        });
      const latencies: number[] = [];
      for (const name of names) {
        latencies.push(await switchTo(name));
      }
      return latencies;
    },
    { names: titles, timeoutMs: SHOWN_TIMEOUT_MS },
  );
}

test("switching from one task to another shows the other one's task view, its p99 recorded", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      for (const title of [SECOND, FIRST]) {
        await page
          .getByRole("tree", { name: "Tasks" })
          .getByRole("treeitem", { level: 1, name: title })
          .click();
        await expect(
          page.getByRole("heading", { level: 1, name: title }),
        ).toBeVisible();
      }

      const latencies = await switchSeries(
        page,
        Array.from({ length: SWITCHES }, (_, index) =>
          index % 2 === 0 ? SECOND : FIRST,
        ),
      );

      process.stdout.write(
        `task switch: p50 ${percentile(latencies, 0.5).toFixed(1)} ms, p99 ${percentile(latencies, 0.99).toFixed(1)} ms, max ${Math.max(...latencies).toFixed(1)} ms over ${String(latencies.length)} switches\n`,
      );
      recordPerfFigure({
        name: "Task switch (p99)",
        value: percentile(latencies, 0.99),
      });
      expect(percentile(latencies, 0.99)).toBeGreaterThan(0);
      expect(percentile(latencies, 0.99)).toBeLessThan(
        Number.POSITIVE_INFINITY,
      );
    },
    { seed: MOCKUP_TASKS },
  );
});

async function taskListReads(page: Page): Promise<number> {
  return (await hostCalls(page)).filter(
    ({ procedure }) => procedure === "task.list",
  ).length;
}

async function showTask(page: Page, title: string): Promise<void> {
  await sidebarTaskRow(page, title).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

test("the task list is read once at start, and not again over three task switches and a visit to Settings left by a hovered Back to app", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app);
      await expect(page).toHaveURL(TASK_VIEW);
      await expect.poll(() => answeredAtLoad(page, ["task.list"])).toBe(true);
      await page.waitForTimeout(CALLS_SETTLE_MS);
      expect(await taskListReads(page)).toBe(1);

      for (const title of [SECOND, FIRST, SECOND]) {
        await showTask(page, title);
      }
      await openOrganization(app, page);
      const back = page.getByRole("link", { name: "Back to app" });
      await back.hover();
      await page.waitForTimeout(HOVER_MS);
      await back.click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(SECOND);
      await page.waitForTimeout(CALLS_SETTLE_MS);

      expect(await taskListReads(page)).toBe(1);
    },
    { seed: mockupTasks(10) },
  );
});
