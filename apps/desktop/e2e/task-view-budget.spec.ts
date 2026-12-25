import { utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { awaitedProcedures, hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { countCallbacks, rest } from "./rest-budget.js";

const PROMPT = "Rate limit the public API";
const ADDED = 199;
const LAST = "note-199.md";
const WORKTREE_CHECK = "task.worktreePresence";
const PANEL_KEPT = "taskPanel.keep";

const OVERSCAN = { grid: 2, list: 5 } as const;

test.afterEach(() => {
  cleanCreatedTasks();
});

function writeDocuments(folder: string): void {
  const newest = Date.now() - 60 * 60 * 1000;
  for (let index = 1; index <= ADDED; index += 1) {
    const number = String(index).padStart(3, "0");
    const html = index % 3 === 0;
    const path = join(
      folder,
      html ? `page-${number}.html` : `note-${number}.md`,
    );
    writeFileSync(
      path,
      html
        ? `<title>Page ${number}</title><p>Measured results, run ${number}.</p>`
        : `# Note ${number}\n\nWhat was found while working, ${number}.`,
    );
    const at = new Date(newest - index * 60 * 1000);
    utimesSync(path, at, at);
  }
}

async function proceduresAsked(page: Page): Promise<string[]> {
  return (await hostCalls(page))
    .map(({ procedure }) => procedure)
    .filter(
      (procedure) => procedure !== WORKTREE_CHECK && procedure !== PANEL_KEPT,
    );
}

function scroller(page: Page): Locator {
  return page.getByRole("main", { name: "Task" });
}

function items(page: Page): Locator {
  return page.getByRole("list", { name: "Documents" }).getByRole("listitem");
}

async function rowTops(page: Page): Promise<number[]> {
  const tops = await items(page).evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().top),
  );
  return [...new Set(tops)];
}

async function columns(page: Page): Promise<number> {
  const tops = await items(page).evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().top),
  );
  return tops.filter((top) => top === tops[0]).length;
}

async function boundOf(page: Page, overscan: number): Promise<number> {
  const height = await scroller(page).evaluate(
    (element) => element.clientHeight,
  );
  const [first = 0, second = 0] = await rowTops(page);
  const rowHeight = second - first;
  expect(rowHeight).toBeGreaterThan(0);
  const perRow = await columns(page);
  return (Math.ceil(height / rowHeight) + 2 * overscan + 2) * perRow;
}

async function scrollTo(page: Page, end: "top" | "bottom"): Promise<void> {
  const place = await scroller(page).boundingBox();
  if (place === null) throw new Error("The task view is not on screen");
  await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2);
  const step = place.height * 2;
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, end === "bottom" ? step : -step);
        return scroller(page).evaluate((element, toBottom) => {
          const { scrollTop, clientHeight, scrollHeight } = element;
          return toBottom
            ? scrollTop + clientHeight >= scrollHeight - 1
            : scrollTop <= 0;
        }, end === "bottom");
      },
      { intervals: [50] },
    )
    .toBe(true);
}

async function expectOnlyVisibleRows(
  page: Page,
  overscan: number,
): Promise<void> {
  await expect(items(page).first()).toBeVisible();
  const bound = await boundOf(page, overscan);
  expect(await items(page).count()).toBeLessThanOrEqual(bound);

  await scrollTo(page, "bottom");
  await expect(items(page).filter({ hasText: LAST })).toBeVisible();
  await expect(items(page).last()).toHaveAttribute("aria-posinset", "200");
  expect(await items(page).count()).toBeLessThanOrEqual(bound);
  await scrollTo(page, "top");
  await expect(items(page).first()).toHaveAttribute("aria-posinset", "1");
}

test("the view of a task with 200 documents mounts only the rows it shows, asks the host nothing more to scroll or change layout, and runs nothing at rest", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(countCallbacks);
      const page = await watchHostCalls(app);
      const { taskFolder } = await createTask(app, page, PROMPT);
      writeDocuments(taskFolder);

      await page
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 1, name: PROMPT, exact: true })
        .click();
      const section = page.getByRole("region", { name: "Documents" });
      await expect(section.getByText("200", { exact: true })).toBeVisible();
      await expect
        .poll(async () =>
          (await awaitedProcedures(page)).filter(
            (procedure) => procedure !== WORKTREE_CHECK,
          ),
        )
        .toEqual([]);
      const asked = await proceduresAsked(page);

      await expectOnlyVisibleRows(page, OVERSCAN.grid);

      await section.getByRole("link", { name: "List" }).click();
      await expect(page).toHaveURL(/\?view=list$/u);
      expect(await columns(page)).toBe(1);
      await expectOnlyVisibleRows(page, OVERSCAN.list);

      await section.getByRole("link", { name: "Grid" }).click();
      await expect(page).not.toHaveURL(/view=/u);
      await scrollTo(page, "bottom");
      await expect(items(page).filter({ hasText: LAST })).toBeVisible();
      expect(await proceduresAsked(page)).toEqual(asked);

      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });
    },
    { env: fakeClaude() },
  );
});
