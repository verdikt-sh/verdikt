import { mkdirSync, rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  createCommentThread,
  installHostClientProbe,
  probedDocumentPath,
  probedTeamBoard,
  probedTeamDocument,
  probedTeamTask,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  ORGANIZATION,
  type RealServer,
  type ServerBackup,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  comeToTheFront,
  openApp,
  openOrganization,
  sidebar,
} from "./server-screen.js";
import {
  leaveSettings,
  memberOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const SAM = { email: "sam@northwind.dev", password: "member-password-1" };
const BEFORE = "Written before the backup";
const SINCE = "Written since the backup";
const AFTER = "Written after the restore";
const PLAN = "# The plan\n\nWe shard the store by key.\n";
const TWO_APPS_IN_TURN = 240_000;

type SharedWork = { title: string; plans: number; comments: number };

const homes: string[] = [];

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
  homes.splice(0).forEach((home) => {
    rmSync(home, { recursive: true, force: true });
  });
});

function computerOf(
  name: string,
): <T>(use: (app: ElectronApplication) => Promise<T>) => Promise<T> {
  const home = prepareTestHome();
  homes.push(home.home);
  return (use) =>
    withApp(test.info().outputPath(`${name}-data`), use, { home });
}

async function sharedBy(server: RealServer): Promise<SharedWork[]> {
  const dump = await server.dump();
  const plans = rowsOf(dump, "document").filter(({ path }) =>
    String(path).endsWith("/plan.md"),
  );
  const threads = rowsOf(dump, "comment_thread");
  const comments = rowsOf(dump, "comment");
  return rowsOf(dump, "task")
    .map(({ id, title }) => ({
      title: String(title),
      plans: plans.filter((row) => row.task_id === id).length,
      comments: comments.filter((comment) =>
        threads.some(
          (thread) => thread.id === comment.thread_id && thread.task_id === id,
        ),
      ).length,
    }))
    .toSorted((a, b) => a.title.localeCompare(b.title));
}

async function shareWork(
  { app, page }: { app: ElectronApplication; page: Page },
  { title, repo }: { title: string; repo?: string },
): Promise<string> {
  const task = await createTask(
    app,
    page,
    title,
    repo === undefined ? {} : { repo },
  );
  writeTaskDocument(task.taskFolder, "plan.md", PLAN);
  let path = "";
  await expect
    .poll(async () => {
      path = await probedDocumentPath(page, task.taskId, "plan.md").catch(
        () => "",
      );
      return path;
    })
    .not.toBe("");
  await createCommentThread(page, {
    taskId: task.taskId,
    path,
    body: `A comment on ${title}`,
  });
  return task.repo;
}

async function connected(
  app: ElectronApplication,
  server: RealServer,
  { account, probe }: { account: typeof OWNER; probe: string },
): Promise<Page> {
  const page = await openApp(app, "light");
  await installHostClientProbe(page, test.info().outputPath(probe));
  await openOrganization(app, page);
  await connectTo(page, server, account);
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
  return page;
}

async function reopened(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(syncStatus(page)).toBeVisible();
  return page;
}

function restoreMessage(page: Page): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: `${ORGANIZATION} was restored from a backup` });
}

async function seenBySam(page: Page, owner: string): Promise<SharedWork[]> {
  const { cards } = await probedTeamBoard(page);
  const tasks = await Promise.all(
    cards
      .filter(({ memberId }) => memberId === owner)
      .map(async ({ taskId, title }) => {
        const view = await probedTeamTask(page, taskId);
        const plans = (view?.documents ?? []).filter(({ path }) =>
          path.endsWith("/plan.md"),
        );
        return {
          title,
          plans: plans.length,
          comments: plans.reduce((sum, plan) => sum + plan.openComments, 0),
        };
      }),
  );
  return tasks.toSorted((a, b) => a.title.localeCompare(b.title));
}

async function planSeenBySam(
  page: Page,
  title: string,
): Promise<{ taskId: string; path: string }> {
  const seen: { taskId: string; path: string }[] = [];
  await expect
    .poll(async () => {
      const { cards } = await probedTeamBoard(page);
      const taskId = cards.find((card) => card.title === title)?.taskId ?? "";
      if (taskId === "") return 0;
      const view = await probedTeamTask(page, taskId);
      const plan = (view?.documents ?? []).find(({ path }) =>
        path.endsWith("/plan.md"),
      );
      return plan === undefined ? 0 : seen.push({ taskId, path: plan.path });
    })
    .toBeGreaterThan(0);
  const [found] = seen;
  if (found === undefined) throw new Error(`no plan of ${title} on the board`);
  return found;
}

const WHOLE = [AFTER, BEFORE, SINCE].map((title) => ({
  title,
  plans: 1,
  comments: 1,
}));

for (const { backup, misses } of [
  { backup: "taken after the last change", misses: false },
  { backup: "older than the last changes", misses: true },
]) {
  test(`a server restored from a backup ${backup} shows a new member all that a connected member shares`, async () => {
    test.setTimeout(TWO_APPS_IN_TURN);
    await withRealServer(async (server) => {
      const invitation = await server.createInvitation(
        await server.createOwner(OWNER),
      );
      await server.accept(invitation, SAM);
      const owner = memberOf(await server.dump(), OWNER.email);

      await withApp(test.info().outputPath("owner-data"), async (app) => {
        const page = await connected(app, server, {
          account: OWNER,
          probe: "owner-probe",
        });
        const repo = await shareWork({ app, page }, { title: BEFORE });
        await expect
          .poll(() => sharedBy(server))
          .toEqual([{ title: BEFORE, plans: 1, comments: 1 }]);
        let kept: ServerBackup = await server.backUp();

        await shareWork({ app, page }, { title: SINCE, repo });
        await expect
          .poll(() => sharedBy(server))
          .toEqual([
            { title: BEFORE, plans: 1, comments: 1 },
            { title: SINCE, plans: 1, comments: 1 },
          ]);
        await expect(syncStatus(page)).toHaveText("Synced");
        if (!misses) kept = await server.backUp();

        const restoredAt = server.mark();
        await server.restore(kept);
        await comeToTheFront(page);
        await expect
          .poll(() => server.requestsSince(restoredAt, "/api/v1/sync/pull"))
          .toBeGreaterThan(0);
        if (misses) {
          await expect(restoreMessage(page)).toBeVisible();
          await page.screenshot({
            path: test.info().outputPath("owner-told-of-the-restore.png"),
          });
        }
        await shareWork({ app, page }, { title: AFTER, repo });
        await expect
          .poll(async () =>
            (await sharedBy(server)).find(({ title }) => title === AFTER),
          )
          .toEqual({ title: AFTER, plans: 1, comments: 1 });
        await expect(syncStatus(page)).toHaveText("Synced");
        if (!misses) await expect(restoreMessage(page)).toHaveCount(0);
        await page.screenshot({
          path: test.info().outputPath("owner-after-restore.png"),
        });
      });

      await withApp(test.info().outputPath("sam-data"), async (app) => {
        const page = await connected(app, server, {
          account: SAM,
          probe: "sam-probe",
        });
        await expect
          .poll(async () =>
            (await seenBySam(page, owner)).map(({ title }) => title),
          )
          .toContain(AFTER);
        await sidebar(page).getByRole("link", { name: "Board" }).click();
        await expect(page.getByRole("main").getByText(AFTER)).toBeVisible();
        await page.screenshot({
          path: test.info().outputPath("sam-after-restore.png"),
        });
        await expect.poll(() => seenBySam(page, owner)).toEqual(WHOLE);
      });
    });
  });
}

test("a comment on a task the restored server lost waits for its author's device, then comes back once with the lost contents", async () => {
  test.setTimeout(TWO_APPS_IN_TURN);
  await withRealServer(async (server) => {
    const invitation = await server.createInvitation(
      await server.createOwner(OWNER),
    );
    await server.accept(invitation, SAM);
    const owner = memberOf(await server.dump(), OWNER.email);
    const onOwnerComputer = computerOf("owner");
    const onSamComputer = computerOf("sam");
    const whole = [
      { title: BEFORE, plans: 1, comments: 1 },
      { title: SINCE, plans: 1, comments: 2 },
    ];

    await onSamComputer(async (app) => {
      await connected(app, server, { account: SAM, probe: "sam-first-probe" });
    });
    const kept = await onOwnerComputer(async (app) => {
      const page = await connected(app, server, {
        account: OWNER,
        probe: "owner-probe",
      });
      const repo = await shareWork({ app, page }, { title: BEFORE });
      await expect
        .poll(() => sharedBy(server))
        .toEqual([{ title: BEFORE, plans: 1, comments: 1 }]);
      const backup = await server.backUp();
      await shareWork({ app, page }, { title: SINCE, repo });
      await expect
        .poll(() => sharedBy(server))
        .toContainEqual({ title: SINCE, plans: 1, comments: 1 });
      await expect(syncStatus(page)).toHaveText("Synced");
      return backup;
    });
    rmSync(kept.blobs, { recursive: true, force: true });
    mkdirSync(kept.blobs);

    await onSamComputer(async (app) => {
      const page = await reopened(app);
      await installHostClientProbe(page, test.info().outputPath("sam-probe"));
      const { taskId, path } = await planSeenBySam(page, SINCE);
      await createCommentThread(page, { taskId, path, body: "Which key?" });
      await expect.poll(() => sharedBy(server)).toEqual(whole);
      await expect(syncStatus(page)).toHaveText("Synced");

      const restoredAt = server.mark();
      await server.restore(kept);
      await comeToTheFront(page);
      await expect
        .poll(() => server.requestsSince(restoredAt, "/api/v1/sync/push"))
        .toBeGreaterThan(0);
      await expect(restoreMessage(page)).toContainText(
        "A colleague's recent work may be missing until they open Verdikt.",
      );
      await page.screenshot({
        path: test.info().outputPath("sam-told-of-the-restore.png"),
      });
      await expect(syncStatus(page)).toHaveText("Syncing");
      expect(await sharedBy(server)).toEqual([
        { title: BEFORE, plans: 1, comments: 1 },
      ]);
    });

    await onOwnerComputer(async (app) => {
      await reopened(app);
      await expect
        .poll(() => sharedBy(server))
        .toEqual([
          { title: BEFORE, plans: 1, comments: 1 },
          { title: SINCE, plans: 1, comments: 1 },
        ]);
    });

    await onSamComputer(async (app) => {
      const page = await reopened(app);
      await installHostClientProbe(
        page,
        test.info().outputPath("sam-again-probe"),
      );
      await expect.poll(() => sharedBy(server)).toEqual(whole);
      await expect.poll(() => seenBySam(page, owner)).toEqual(whole);
      expect(
        await probedTeamDocument(page, await planSeenBySam(page, BEFORE)),
      ).toMatchObject({ content: PLAN });
    });
  });
});
