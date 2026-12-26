import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { memberTask, openBoard } from "./board-screen.js";
import { focusSession, sessionScreen } from "./comments-screen.js";
import {
  cleanCreatedTasks,
  createTask,
  type CreatedTask,
} from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import { memberTaskLink, openMemberTask } from "./member-task-screen.js";
import {
  commentOnPassage,
  connectAs,
  copiesIn,
  documentLink,
  pickUp,
  sharedOf,
  taskView,
  threadsOn,
  worktreeIn,
} from "./picked-up-task-screen.js";
import {
  commentThread,
  reader,
  taskPanel,
  writeTaskDocument,
  writeWorktreeFile,
} from "./reader-screen.js";
import {
  ORGANIZATION,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  APP_URL,
  comeToTheFront,
  confirmMove,
  moveQuestion,
  moveToOrganization,
  openApp,
  sidebar,
} from "./server-screen.js";
import { resumeButton, sessionOffBar, sessionRow } from "./session-screen.js";
import { showTaskView, taskRow, typeHook } from "./session-status-screen.js";
import { memberOf, OWNER, rowsOf } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Shard the token store";
const OTHER_TITLE = "Throttle the tokens";
const SESSION_PROMPT = "Read their plan";
const PLAN = [
  "# The plan",
  "",
  "We shard the store by key.",
  "",
  "Each shard keeps its own index.",
  "",
].join("\n");
const SAMS_QUOTE = "shard the store";
const SAMS_COMMENT = "By key, or by tenant?";
const MARIES_QUOTE = "its own index";
const MARIES_COMMENT = "One index per shard, rebuilt nightly.";
const MARIES_FILE = "src/shard.ts";
const MARIES_CODE = "export const shards = 8;\n";
const BEFORE = "typed-before-the-move";
const IN_PERSONAL = "typed-in-personal";
const SHARED_AGAIN = "typed-once-shared-again";
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const TWO_APPS_AND_THREE_MOVES = 360_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

function shownSpace(page: Page, name: string): Locator {
  return sidebar(page).locator("footer").getByRole("button", { name });
}

async function showOrganization(page: Page): Promise<void> {
  await shownSpace(page, "Personal").click();
  await page.getByRole("menuitemradio", { name: ORGANIZATION }).click();
  await expect(shownSpace(page, ORGANIZATION)).toBeVisible();
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function commentMarks(page: Page): Locator {
  return taskPanel(page).getByRole("button", {
    name: "1 comment on this passage",
  });
}

async function openPlan(page: Page): Promise<void> {
  await showTaskView(page, TITLE);
  await documentLink(taskView(page), "plan.md").click();
  await expect(
    reader(page, "plan.md").getByRole("heading", { level: 1 }),
  ).toBeVisible();
}

async function expectSamsComment(page: Page): Promise<void> {
  const thread = commentThread(page, SAMS_QUOTE);
  await expect(async () => {
    if ((await thread.count()) === 0) {
      await commentMarks(page).first().click();
    }
    await expect(thread.getByText(SAMS_COMMENT)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

async function liveRowsOf(
  server: RealServer,
  taskId: string,
  owner: string,
): Promise<Record<"tasks" | "documents" | "threads" | "comments", number>> {
  const dump = await server.dump();
  const mine = memberOf(dump, owner);
  const live = (table: string) =>
    rowsOf(dump, table).filter(
      (row) => row.deleted_at === null && row.owner === mine,
    );
  const threads = live("comment_thread").filter(
    (row) => row.task_id === taskId,
  );
  const threadIds = new Set(threads.map(({ id }) => id));
  return {
    tasks: live("task").filter(({ id }) => id === taskId).length,
    documents: live("document").filter((row) => row.task_id === taskId).length,
    threads: threads.length,
    comments: live("comment").filter((row) => threadIds.has(row.thread_id))
      .length,
  };
}

async function conversationCopiesOf(
  server: RealServer,
  taskId: string,
): Promise<number> {
  return (await server.conversationCopies()).filter(
    (copy) =>
      copy.task_id === taskId &&
      !server.copyContent(String(copy.id)).equals(Buffer.alloc(0)),
  ).length;
}

const SAMS_WHOLE_TASK = { tasks: 1, documents: 2, threads: 1, comments: 1 };
const NOTHING_LEFT = { tasks: 0, documents: 0, threads: 0, comments: 0 };

async function askToMoveToPersonal(page: Page): Promise<Locator> {
  await showTaskView(page, TITLE);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "More actions" })
    .click();
  await page.getByRole("menuitem", { name: "Move to Personal" }).click();
  const question = moveQuestion(page, "Personal");
  await expect(question).toBeVisible();
  return question;
}

async function expectSessionAlive(
  page: Page,
  { taskId, sessionId }: CreatedTask,
  typed: string,
): Promise<void> {
  await sessionRow(page, TITLE).click();
  await expect(page).toHaveURL(
    new RegExp(`/tasks/${taskId}/sessions/${sessionId}(?:\\?.*)?$`, "u"),
  );
  await expectTerminalText(page, "fake claude");
  await focusSession(page);
  await page.keyboard.type(typed);
  await page.keyboard.press("Enter");
  await expect(sessionScreen(page)).toContainText(typed);
}

test("on a real server, a task another member picked up goes back to Personal whole, ends for them with their worktree kept, and is whole for them once moved to the organization again", async () => {
  test.setTimeout(TWO_APPS_AND_THREE_MOVES);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(
      test.info().outputPath("sam", "user-data"),
      async (sam) => {
        const samPage = await openApp(sam, "light");
        const shared = await createTask(sam, samPage, TITLE);
        writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
        await openPlan(samPage);
        await commentOnPassage(samPage, {
          name: "plan.md",
          from: "shard",
          to: "store",
          body: SAMS_COMMENT,
        });
        await connectAs(sam, samPage, server, MEMBER);
        await moveToOrganization(samPage, {
          title: TITLE,
          organization: ORGANIZATION,
        });
        await sharedOf(server, shared.taskId, ["plan.md", "task.md"]);
        await threadsOn(server, shared.taskId, 1);

        await withApp(
          test.info().outputPath("marie", "user-data"),
          async (marie) => {
            const page = await openApp(marie, "light");
            await connectAs(marie, page, server, OWNER);
            const { repo } = await createTask(marie, page, OTHER_TITLE);
            await pickUp(page, {
              repo,
              taskId: shared.taskId,
              title: TITLE,
              prompt: SESSION_PROMPT,
            });
            const worktree = await worktreeIn(repo, shared.taskId);
            await expect
              .poll(() => copiesIn(worktree, shared.taskFolder))
              .toMatchObject({ "plan.md": PLAN });
            writeWorktreeFile(worktree, MARIES_FILE, MARIES_CODE);
            await documentLink(taskView(page), "plan.md").click();
            await expect(commentMarks(page)).toHaveCount(1);
            await commentOnPassage(page, {
              name: "plan.md",
              from: "its",
              to: "index",
              body: MARIES_COMMENT,
            });
            await threadsOn(server, shared.taskId, 2);
            await sessionRow(page, /^Read their plan/u).click();
            await expectTerminalText(page, "fake claude");

            await comeToTheFront(samPage);
            await openPlan(samPage);
            await expect(commentMarks(samPage)).toHaveCount(2);
            await expectSessionAlive(samPage, shared, BEFORE);
            await typeHook(samPage, "Stop");
            await expect
              .poll(() => conversationCopiesOf(server, shared.taskId))
              .toBe(1);
            const question = await askToMoveToPersonal(samPage);
            await expect(question).toContainText(
              "If a teammate picked up this task, their agent stops",
            );
            await expect(question).toContainText("Your teammates' comments");
            await expect(question).toContainText(
              "The server's copies of its conversations are deleted.",
            );
            await confirmMove(samPage, "Personal");

            const moved = toast(samPage, "Moved to Personal");
            await expect(moved).toBeVisible();
            await expect(taskRow(samPage, TITLE)).toHaveCount(0);
            await expect(taskView(samPage)).toBeVisible();
            await moved.getByRole("button", { name: "Open" }).click();
            await expect(shownSpace(samPage, "Personal")).toBeVisible();
            await expect(samPage).toHaveURL(
              new RegExp(`^${APP_URL}tasks/${shared.taskId}(?:\\?.*)?$`, "u"),
            );
            await expect(taskRow(samPage, TITLE)).toBeVisible();
            await expect
              .poll(() => liveRowsOf(server, shared.taskId, MEMBER.email))
              .toEqual(NOTHING_LEFT);
            await expect
              .poll(() => conversationCopiesOf(server, shared.taskId))
              .toBe(0);

            await comeToTheFront(page);
            const removed = taskRow(page, `${TITLE}, removed`);
            await expect(removed).toBeVisible({ timeout: 30_000 });
            await removed.click();
            await expect(
              taskView(page).getByText(/removed this task\./u),
            ).toBeVisible();
            await sessionRow(page, /^Read their plan/u).click();
            await expect(
              sessionOffBar(page, /removed this task\./u),
            ).toBeVisible();
            await expect(resumeButton(page)).toHaveCount(0);
            expect(readFileSync(join(worktree, MARIES_FILE), "utf8")).toBe(
              MARIES_CODE,
            );
            await openBoard(page);
            await expect(memberTaskLink(page, TITLE)).toHaveCount(0);

            await comeToTheFront(samPage);
            await openPlan(samPage);
            await expect(commentMarks(samPage)).toHaveCount(1);
            await expectSamsComment(samPage);
            await expect(commentThread(samPage, MARIES_QUOTE)).toHaveCount(0);
            expect(existsSync(join(shared.taskFolder, "plan.md"))).toBe(true);
            await expectSessionAlive(samPage, shared, IN_PERSONAL);
            await expect(sessionScreen(samPage)).toContainText(BEFORE);

            await showOrganization(samPage);
            await moveToOrganization(samPage, {
              title: TITLE,
              organization: ORGANIZATION,
            });
            await expect
              .poll(() => liveRowsOf(server, shared.taskId, MEMBER.email))
              .toEqual(SAMS_WHOLE_TASK);

            await comeToTheFront(page);
            await openMemberTask(page, { taskId: shared.taskId, title: TITLE });
            await documentLink(memberTask(page), "plan.md").click();
            await expect(
              reader(page, "plan.md").getByText("We shard the store by key."),
            ).toBeVisible();
            await expectSamsComment(page);
            await expect(taskRow(page, TITLE)).toBeVisible();
            await expectSessionAlive(samPage, shared, SHARED_AGAIN);
            await expect(sessionScreen(samPage)).toContainText(BEFORE);
            await typeHook(samPage, "Stop");
            await expect
              .poll(() => conversationCopiesOf(server, shared.taskId))
              .toBe(1);
          },
          { env: fakeClaude() },
        );
      },
      KEEPS_A_CONVERSATION,
    );
  });
});

test("a task moved to Personal and to the organization again while the server is stopped and the computer offline is whole on the server once it is back", async () => {
  test.setTimeout(TWO_APPS_AND_THREE_MOVES);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, "light");
      const shared = await createTask(app, page, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await openPlan(page);
      await commentOnPassage(page, {
        name: "plan.md",
        from: "shard",
        to: "store",
        body: SAMS_COMMENT,
      });
      await connectAs(app, page, server, OWNER);
      await moveToOrganization(page, {
        title: TITLE,
        organization: ORGANIZATION,
      });
      await expect
        .poll(() => liveRowsOf(server, shared.taskId, OWNER.email))
        .toEqual(SAMS_WHOLE_TASK);

      await server.stop();
      await page.context().setOffline(true);
      const question = await askToMoveToPersonal(page);
      await expect(question).toContainText(
        "your team still sees the task until it can",
      );
      await confirmMove(page, "Personal");
      const moved = toast(page, "Moved to Personal");
      await expect(moved).toContainText("Your team still sees it");
      await moved.getByRole("button", { name: "Open" }).click();
      await expect(taskRow(page, TITLE)).toBeVisible();
      writeTaskDocument(shared.taskFolder, "offline.md", "# Offline\n");
      await showTaskView(page, TITLE);
      await expect(documentLink(taskView(page), "offline.md")).toBeVisible();
      await showOrganization(page);
      await moveToOrganization(page, {
        title: TITLE,
        organization: ORGANIZATION,
      });

      await server.restart();
      await page.context().setOffline(false);
      await expect
        .poll(() => liveRowsOf(server, shared.taskId, OWNER.email))
        .toEqual({ ...SAMS_WHOLE_TASK, documents: 3 });
      await expect(sidebar(page).locator("footer")).toContainText("Synced");
      expect(await liveRowsOf(server, shared.taskId, OWNER.email)).toEqual({
        ...SAMS_WHOLE_TASK,
        documents: 3,
      });
      await openPlan(page);
      await expectSamsComment(page);
    });
  });
});
