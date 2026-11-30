import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { SYNC_PUSH_MAX_MUTATIONS } from "@repo/server-contract/sync.contract";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  boardColumns,
  boardScroller,
  memberTask,
  openBoard,
} from "./board-screen.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization } from "./server-screen.js";
import { leaveSettings, OWNER, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TASKS = 200;
const DOCUMENTS_PER_TASK = 10;
const DOCUMENTS = TASKS * DOCUMENTS_PER_TASK;
const TASKS_PER_PUSH = Math.floor(
  SYNC_PUSH_MAX_MUTATIONS / (1 + DOCUMENTS_PER_TASK),
);
const SAM_MAC = randomUUID();
const COPIES = "shared-documents";
const LONG_TASKS = "__memberCopiesLongTasks";
const WINDOW = { width: 1440, height: 900 };
const OPEN_MS = 200;
const COPIES_TWO_THOUSAND = 300_000;

useRealPostgres();

function documentText(task: number, document: number): string {
  return [
    `# Document ${String(document)} of task ${String(task)}`,
    "",
    `Paragraph ${String(task * DOCUMENTS_PER_TASK + document)} reads the router and every handler.`,
    "",
  ].join("\n");
}

function titleOf(task: number): string {
  return `Their task ${String(task)}`;
}

async function samSharesDocuments(
  server: RealServer,
  token: string,
): Promise<void> {
  const base = Date.now() - TASKS * 1000;
  let id = 0;
  for (let first = 1; first <= TASKS; first += TASKS_PER_PUSH) {
    const mutations: { id: number; name: string; args: object }[] = [];
    for (
      let task = first;
      task < Math.min(first + TASKS_PER_PUSH, TASKS + 1);
      task += 1
    ) {
      const at = new Date(base + task * 1000).toISOString();
      const row = {
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
      };
      const taskId = randomUUID();
      id += 1;
      mutations.push({
        id,
        name: "task.save",
        args: {
          ...row,
          id: taskId,
          title: titleOf(task),
          repoName: "verdikt",
          branch: null,
          position: task,
          state: "on",
          pinned: false,
          archivedAt: null,
          archivedDocuments: null,
        },
      });
      for (let document = 1; document <= DOCUMENTS_PER_TASK; document += 1) {
        const text = documentText(task, document);
        const contentHash = await server.uploadAs(token, text);
        id += 1;
        mutations.push({
          id,
          name: "document.save",
          args: {
            ...row,
            id: randomUUID(),
            taskId,
            path: `doc-${String(document)}.md`,
            contentHash,
            size: Buffer.byteLength(text),
          },
        });
      }
    }
    await server.pushAs(token, SAM_MAC, mutations);
  }
}

function copiesOnDisk(userData: string): number {
  const root = join(userData, COPIES);
  if (!existsSync(root)) return 0;
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith(".md"),
  ).length;
}

async function watchLongTasks(page: Page): Promise<void> {
  await page.evaluate((record) => {
    const entries: PerformanceEntry[] = [];
    Reflect.set(window, record, entries);
    new PerformanceObserver((list) => {
      entries.push(...list.getEntries());
    }).observe({ type: "longtask" });
  }, LONG_TASKS);
}

function longTasksSeen(page: Page): Promise<number> {
  return page.evaluate(
    (record) => (Reflect.get(window, record) as PerformanceEntry[]).length,
    LONG_TASKS,
  );
}

function scrollThrough(scroller: Locator): Promise<void> {
  return scroller.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        const end = element.scrollHeight - element.clientHeight;
        const scroll = (): void => {
          element.scrollTop = Math.min(
            element.scrollTop + element.clientHeight * 2,
            end,
          );
          if (element.scrollTop < end) {
            requestAnimationFrame(scroll);
            return;
          }
          setTimeout(resolve, 500);
        };
        requestAnimationFrame(scroll);
      }),
  );
}

function openedIn(page: Page, name: string): Promise<number> {
  return page.evaluate(
    (shown) =>
      new Promise<number>((resolve) => {
        const link = [
          ...document.querySelectorAll('[aria-label="Documents"] a'),
        ].find((element) =>
          [...element.querySelectorAll("span")].some(
            (span) => span.textContent === shown,
          ),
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

test(
  "while 2000 documents of a colleague are copied in the background, the Board scrolls with no long task and one of them opens in under 200 ms",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(COPIES_TWO_THOUSAND);
    await withRealServer(async (server) => {
      const ownerToken = await server.createOwner(OWNER);
      const samToken = await server.accept(
        await server.createInvitation(ownerToken),
        MEMBER,
      );
      await samSharesDocuments(server, samToken);
      const userData = test.info().outputPath("user-data");

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await page.setViewportSize(WINDOW);
        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        await openBoard(page);
        await expect
          .poll(() => copiesOnDisk(userData), { timeout: 60_000 })
          .toBeGreaterThan(0);

        await watchLongTasks(page);
        await scrollThrough(boardScroller(page));

        expect(await longTasksSeen(page)).toBe(0);

        await boardColumns(page).nth(1).getByRole("link").last().click();
        await expect(
          memberTask(page).getByRole("list", { name: "Documents" }),
        ).toBeVisible();
        expect(copiesOnDisk(userData)).toBeLessThan(DOCUMENTS);

        const opened = await openedIn(page, "doc-1.md");
        recordPerfFigure({
          name: "Board: open a colleague's document while 2,000 copy (one run)",
          value: opened,
          budget: OPEN_MS,
        });
        expect(opened).toBeGreaterThanOrEqual(0);
        expect(opened).toBeLessThan(OPEN_MS);

        await expect
          .poll(() => copiesOnDisk(userData), {
            timeout: COPIES_TWO_THOUSAND / 2,
          })
          .toBe(DOCUMENTS);
      });
    });
  },
);
