import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { expect, type Page, test } from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { longTasksOf, recordLongTasks } from "./long-tasks.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  foundFiles,
  fullPageButton,
  htmlFrame,
  taskDocumentRow,
  reader,
  reloadWithTab,
  searchFiles,
  tab,
  taskPanel,
  writeTaskDocument,
  writeWorktreeFile,
} from "./reader-screen.js";
import { countCallbacks, rest } from "./rest-budget.js";
import { terminalScreen } from "./terminal-screen.js";
import { watchWorkerMessages, workerMessages } from "./worker-messages.js";

const WINDOW = { width: 1440, height: 900 };
const OVERSCAN = 8;
const CODE_LINE_HEIGHT = 20;
const PARTIAL_LINES = 2;
const CODE_OVERSCAN = 30;
const SMALLEST_BLOCK = 24;

test.afterEach(() => {
  cleanCreatedTasks();
});

function research(lines: number): string {
  const text: string[] = ["# Research: rate limiting on the public API", ""];
  for (let index = 1; text.length < lines; index += 1) {
    text.push(
      index % 10 === 0
        ? `## Group ${index}`
        : `Paragraph ${index} reads the router, the auth middleware and every handler.`,
      "",
    );
  }
  return text.join("\n");
}

async function settled(page: Page): Promise<void> {
  await expect(terminalScreen(page)).toBeVisible();
}

function openedIn(page: Page, name: string): Promise<number> {
  return page.evaluate(
    (shown) =>
      new Promise<number>((resolve) => {
        const link = [...document.querySelectorAll('[role="listitem"] a')].find(
          (element) => element.textContent.startsWith(shown),
        );
        if (!(link instanceof HTMLElement)) {
          resolve(-1);
          return;
        }
        const started = performance.now();
        const heading = `[role="document"][aria-label="${shown}"] [data-index] h1`;
        const frame = (): void => {
          if (document.querySelector(heading) !== null) {
            resolve(performance.now() - started);
            return;
          }
          requestAnimationFrame(frame);
        };
        link.click();
        requestAnimationFrame(frame);
      }),
    name,
  );
}

function program(lines: number): string {
  return Array.from(
    { length: lines },
    (_, index) => `const v${index + 1} = ${index + 1};`,
  ).join("\n");
}

async function findBigFile(page: Page): Promise<void> {
  await expect(taskDocumentRow(page, "task.md")).toBeVisible();
  await searchFiles(taskPanel(page)).fill("big");
  await expect(
    foundFiles(taskPanel(page)).getByRole("option").first(),
  ).toContainText("big.ts");
}

function codeOpenedIn(page: Page, name: string): Promise<number> {
  return page.evaluate(
    (shown) =>
      new Promise<number>((resolve) => {
        const text = `[role="document"][aria-label="${shown}, source"] [data-index]`;
        const started = performance.now();
        const frame = (): void => {
          if (document.querySelector(text) !== null) {
            resolve(performance.now() - started);
            return;
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    name,
  );
}

test(
  "a .md of 3,000 lines opens cold, its time recorded",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await page.setViewportSize(WINDOW);
        const { taskFolder } = await createTask(app, page, "Read it fast");
        writeTaskDocument(taskFolder, "research.md", research(3000));
        await expect(taskDocumentRow(page, "research.md")).toBeVisible();
        await settled(page);

        const opened = await openedIn(page, "research.md");
        recordPerfFigure({
          name: "Reader: open a .md of 3,000 lines, cold (one run)",
          value: opened,
        });
        expect(opened).toBeGreaterThan(0);
        expect(opened).toBeLessThan(Number.POSITIVE_INFINITY);
      },
      { env: fakeClaude() },
    );
  },
);

test("a fast scroll through 3,000 lines mounts only the blocks it shows, its long tasks recorded", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Scroll it fast");
      writeTaskDocument(taskFolder, "research.md", research(3000));
      await settled(page);
      await taskDocumentRow(page, "research.md").getByRole("link").click();
      const document = reader(page, "research.md");
      await expect(document.locator("[data-index]").first()).toBeVisible();
      const height = await document.evaluate((element) => element.clientHeight);
      const bound = Math.ceil(height / SMALLEST_BLOCK) + 2 * OVERSCAN;

      const scrolled = await document.evaluate(
        (element, limit) =>
          new Promise<{ longTasks: number[]; mounted: number }>((resolve) => {
            const entries: PerformanceEntry[] = [];
            let mounted = 0;
            const observer = new PerformanceObserver((list) => {
              entries.push(...list.getEntries());
            });
            observer.observe({ type: "longtask" });
            const step = element.clientHeight * 3;
            const scroll = (): void => {
              element.scrollTop += step;
              mounted = Math.max(
                mounted,
                element.querySelectorAll("[data-index]").length,
              );
              if (
                element.scrollTop + element.clientHeight <
                element.scrollHeight
              ) {
                requestAnimationFrame(scroll);
                return;
              }
              setTimeout(() => {
                observer.disconnect();
                resolve({
                  longTasks: entries.map((entry) => entry.duration),
                  mounted,
                });
              }, limit);
            };
            requestAnimationFrame(scroll);
          }),
        500,
      );

      recordLongTasks(
        "Reader: fast scroll through a .md of 3,000 lines",
        longTasksOf(scrolled.longTasks),
      );
      expect(scrolled.mounted).toBeGreaterThan(0);
      expect(scrolled.mounted).toBeLessThanOrEqual(bound);
    },
    { env: fakeClaude() },
  );
});

test(
  "a .ts of 20,000 lines opens cold, its time recorded",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await page.setViewportSize(WINDOW);
        const { worktree } = await createTask(app, page, "Read code fast");
        writeWorktreeFile(worktree, "src/big.ts", program(20_000));
        await settled(page);
        await findBigFile(page);
        const opened = codeOpenedIn(page, "big.ts");
        await page.keyboard.press("Enter");

        const openedMs = await opened;
        recordPerfFigure({
          name: "Reader: open a .ts of 20,000 lines, cold (one run)",
          value: openedMs,
        });
        expect(openedMs).toBeGreaterThan(0);
        expect(openedMs).toBeLessThan(Number.POSITIVE_INFINITY);
      },
      { env: fakeClaude() },
    );
  },
);

test("a fast scroll through 20,000 lines mounts only the lines it shows, its long tasks recorded", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { worktree } = await createTask(app, page, "Scroll code fast");
      writeWorktreeFile(worktree, "src/big.ts", program(20_000));
      await settled(page);
      await findBigFile(page);
      await page.keyboard.press("Enter");
      const document = reader(page, "big.ts, source");
      await expect(document.locator("[data-index]").first()).toBeVisible();
      await expect(document.locator("[data-ink]").first()).toBeVisible();
      const height = await document.evaluate((element) => element.clientHeight);
      const bound =
        Math.ceil(height / CODE_LINE_HEIGHT) +
        PARTIAL_LINES +
        2 * CODE_OVERSCAN;

      const scrolled = await document.evaluate(
        (element, limit) =>
          new Promise<{ longTasks: number[]; mounted: number }>((resolve) => {
            const entries: PerformanceEntry[] = [];
            let mounted = 0;
            const observer = new PerformanceObserver((list) => {
              entries.push(...list.getEntries());
            });
            observer.observe({ type: "longtask" });
            const step = element.clientHeight * 3;
            const scroll = (): void => {
              element.scrollTop += step;
              mounted = Math.max(
                mounted,
                element.querySelectorAll("[data-index]").length,
              );
              if (
                element.scrollTop + element.clientHeight <
                element.scrollHeight
              ) {
                requestAnimationFrame(scroll);
                return;
              }
              setTimeout(() => {
                observer.disconnect();
                resolve({
                  longTasks: entries.map((entry) => entry.duration),
                  mounted,
                });
              }, limit);
            };
            requestAnimationFrame(scroll);
          }),
        500,
      );

      recordLongTasks(
        "Reader: fast scroll through a .ts of 20,000 lines",
        longTasksOf(scrolled.longTasks),
      );
      expect(scrolled.mounted).toBeGreaterThan(0);
      expect(scrolled.mounted).toBeLessThanOrEqual(bound);
    },
    { env: fakeClaude() },
  );
});

test("nothing runs at rest with a .ts of 20,000 lines open", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(countCallbacks);
      const page = await watchWorkerMessages(app);
      await page.setViewportSize(WINDOW);
      const { worktree } = await createTask(app, page, "Rest on code");
      writeWorktreeFile(worktree, "src/big.ts", program(20_000));
      await findBigFile(page);
      await page.keyboard.press("Enter");
      await expect(
        reader(page, "big.ts, source").locator("[data-ink]").first(),
      ).toBeVisible();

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

test("switching tabs parses nothing again, and nothing runs at rest with a document open, in the panel or full page", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(countCallbacks);
      const page = await watchWorkerMessages(app);
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Switch tabs");
      writeTaskDocument(taskFolder, "research.md", research(600));
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n\nShort.\n");
      await taskDocumentRow(page, "research.md").getByRole("link").click();
      await expect(reader(page, "research.md")).toBeVisible();
      await reloadWithTab(
        page,
        `.verdikt/tasks/${basename(taskFolder)}/notes.md`,
      );
      await expect(reader(page, "research.md")).toBeVisible();
      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();
      await expect.poll(async () => (await workerMessages(page)).parse).toBe(2);

      for (const name of ["research.md", "notes.md", "research.md"]) {
        await tab(page, name).click();
        await expect(reader(page, name)).toBeVisible();
      }

      expect((await workerMessages(page)).parse).toBe(2);
      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });

      await fullPageButton(page).click();
      await expect(fullPageButton(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });
      expect((await workerMessages(page)).parse).toBe(2);
    },
    { env: fakeClaude() },
  );
});

test("an .html behind another tab keeps its frame alive, and nothing of the app runs at rest with it hidden or shown", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(countCallbacks);
      const page = await watchWorkerMessages(app);
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Hide a report");
      writeTaskDocument(
        taskFolder,
        "report.html",
        "<!doctype html><h1>Rate limits</h1><script>setInterval(function () { document.title = String(Date.now()); }, 16);</script>",
      );
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n\nShort.\n");
      await taskDocumentRow(page, "report.html").getByRole("link").click();
      await expect(
        htmlFrame(page, "report.html").getByRole("heading", {
          name: "Rate limits",
        }),
      ).toBeVisible();
      expect(page.frames()).toHaveLength(2);

      await reloadWithTab(
        page,
        `.verdikt/tasks/${basename(taskFolder)}/notes.md`,
      );
      await expect(
        htmlFrame(page, "report.html").getByRole("heading", {
          name: "Rate limits",
        }),
      ).toBeVisible();
      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();
      await expect(taskPanel(page).locator("iframe")).toHaveCount(1);
      expect(page.frames()).toHaveLength(2);
      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });

      await tab(page, "report.html").click();
      await expect(
        htmlFrame(page, "report.html").getByRole("heading", {
          name: "Rate limits",
        }),
      ).toBeVisible();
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

test("searching the worktree's files asks the host nothing per keystroke", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app);
      await page.setViewportSize(WINDOW);
      const { worktree } = await createTask(app, page, "Search quietly");
      for (let index = 0; index < 200; index += 1) {
        writeWorktreeFile(worktree, `src/part-${index}/router-${index}.ts`, "");
      }
      await expect(taskDocumentRow(page, "task.md")).toBeVisible();
      await searchFiles(taskPanel(page)).click();
      await expect(
        taskPanel(page).getByText(/Type to search the 201 files/),
      ).toBeVisible();
      await sleep(500);
      const before = (await hostCalls(page)).length;

      await page.keyboard.type("router-19", { delay: 30 });
      await expect(
        taskPanel(page).getByRole("option", { name: /router-19\.ts/ }),
      ).toBeVisible();
      await page.keyboard.press("Backspace");
      await page.keyboard.type("9");

      expect((await hostCalls(page)).length).toBe(before);
    },
    { env: fakeClaude() },
  );
});
