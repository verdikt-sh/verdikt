import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { boardColumns, memberTask, openBoard } from "./board-screen.js";
import {
  cleanCreatedTasks,
  createTask,
  worktreeOnceAdded,
} from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { comeToTheFront, openApp, openOrganization } from "./server-screen.js";
import { leaveSettings, OWNER, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Shard the token store";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const NEW_PLAN = ["# The plan", "", "We shard the store by tenant.", ""].join(
  "\n",
);
const LONG_TASKS = "__pickUpLongTasks";
const IDLE_MS = 30_000;
const QUIET_MS = 2000;
const TWO_APPS_IDLE_A_WHILE = 300_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function connectAs(
  app: ElectronApplication,
  page: Page,
  server: RealServer,
  account: { email: string; password: string },
): Promise<void> {
  await openOrganization(app, page);
  await connectTo(page, server, account);
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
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

function lockedPlanIn(worktree: string): string | null {
  const root = join(worktree, ".verdikt", "tasks", basename(worktree));
  if (!existsSync(root)) return null;
  const plan = readdirSync(root, { recursive: true, encoding: "utf8" }).find(
    (path) => path.endsWith("plan.md") && statSync(join(root, path)).isFile(),
  );
  return plan === undefined ? null : readFileSync(join(root, plan), "utf8");
}

async function settled(server: RealServer): Promise<void> {
  let heard = -1;
  while (heard !== server.requestsSince(0)) {
    heard = server.requestsSince(0);
    await sleep(QUIET_MS);
  }
}

test(
  "a rewrite of a document of a member task I picked up reaches my copy with no long task in the window, and nothing asks the server at rest",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(TWO_APPS_IDLE_A_WHILE);
    await withRealServer(async (server) => {
      const ownerToken = await server.createOwner(OWNER);
      await server.accept(await server.createInvitation(ownerToken), MEMBER);

      await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
        const samPage = await openApp(sam, "light");
        const shared = await createTask(sam, samPage, TITLE);
        writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
        await connectAs(sam, samPage, server, MEMBER);

        await withApp(
          test.info().outputPath("me", "user-data"),
          async (me) => {
            const page = await openApp(me, "light");
            const { repo } = await createTask(me, page, "Throttle the tokens");
            await connectAs(me, page, server, OWNER);
            await openBoard(page);
            await boardColumns(page)
              .nth(1)
              .getByRole("link")
              .filter({ hasText: TITLE })
              .click();
            await memberTask(page)
              .getByRole("button", { name: "Pick up" })
              .click();
            await memberTask(page)
              .getByRole("button", { name: basename(repo), exact: true })
              .click();
            await expect(page).toHaveURL(
              new RegExp(`/tasks/${shared.taskId}$`, "u"),
            );
            let worktree = "";
            await expect
              .poll(() => {
                worktree = worktreeOnceAdded(repo, shared.taskId);
                return worktree;
              })
              .not.toBe("");
            await expect.poll(() => lockedPlanIn(worktree)).toBe(PLAN);
            await watchLongTasks(page);

            await comeToTheFront(samPage);
            writeTaskDocument(shared.taskFolder, "plan.md", NEW_PLAN);

            await expect
              .poll(() => lockedPlanIn(worktree), { timeout: 30_000 })
              .toBe(NEW_PLAN);
            expect(await longTasksSeen(page)).toBe(0);

            await settled(server);
            const mark = server.mark();
            await sleep(IDLE_MS);
            expect(server.requestsSince(mark)).toBe(0);
          },
          { env: fakeClaude() },
        );
      });
    });
  },
);
