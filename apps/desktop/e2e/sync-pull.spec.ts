import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { commentOnDocument } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  commentThread,
  openFiles,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  comeToTheFront,
  openApp,
  openOrganization,
  sidebar,
} from "./server-screen.js";
import { openSessionView } from "./session-screen.js";
import {
  argsOf,
  leaveSettings,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const TITLE = "Throttle the tokens";
const RENAMED = "Throttle the tokens per key";
const RENAMED_AGAIN = "Throttle the tokens per key and route";
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const QUOTE = "throttle every token";
const REPLY = "The other Mac agrees: per key.";
const OTHER_MAC = randomUUID();
const PULLS_IN_A_WHILE = 120_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function renameElsewhere(
  server: RealServer,
  { mutation, title }: { mutation: number; title: string },
): Promise<void> {
  const [task] = rowsOf(await server.dump(), "task");
  if (task === undefined) {
    throw new Error("the server holds no task to rename");
  }
  await server.pushAs(await server.signIn(OWNER), OTHER_MAC, [
    {
      id: mutation,
      name: "task.save",
      args: { ...argsOf(task), title, updatedAt: new Date().toISOString() },
    },
  ]);
}

async function replyElsewhere(server: RealServer): Promise<void> {
  const [thread] = rowsOf(await server.dump(), "comment_thread");
  if (thread === undefined) {
    throw new Error("the server holds no comment thread to reply to");
  }
  const now = new Date().toISOString();
  await server.pushAs(await server.signIn(OWNER), OTHER_MAC, [
    {
      id: 2,
      name: "comment.save",
      args: {
        id: randomUUID(),
        visibility: thread.visibility,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        threadId: thread.id,
        body: REPLY,
        editedAt: null,
      },
    },
  ]);
}

function taskTitled(page: Page, title: string) {
  return sidebar(page)
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 })
    .getByText(title, { exact: true });
}

test("a rename and a reply pushed by another Mac of the same member reach the screen with no action, and the app's own echo changes nothing", async () => {
  test.setTimeout(PULLS_IN_A_WHILE);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");

    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      const created = await createTask(app, page, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      await commentOnDocument(page, {
        taskId: created.taskId,
        name: "plan.md",
        quotes: [QUOTE],
      });
      await expect
        .poll(async () => rowsOf(await server.dump(), "comment_thread").length)
        .toBe(1);
      await expect(taskTitled(page, TITLE)).toBeVisible();
      await openSessionView(page, created, TITLE);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(openFiles(page)).toContainText("plan.md");
      await taskPanel(page)
        .getByRole("button", { name: "1 comment on this passage" })
        .click();
      const thread = commentThread(page, QUOTE);
      await expect(thread).toBeVisible();
      await expect(thread.getByText(REPLY)).toBeHidden();

      await renameElsewhere(server, { mutation: 1, title: RENAMED });
      await replyElsewhere(server);

      await expect(taskTitled(page, RENAMED)).toBeVisible();
      await expect(thread.getByText(REPLY)).toBeVisible();
      await expect(syncStatus(page)).toHaveText("Synced");

      await server.restart();
      await comeToTheFront(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      await renameElsewhere(server, { mutation: 3, title: RENAMED_AGAIN });

      await expect(taskTitled(page, RENAMED_AGAIN)).toBeVisible();
    });
  });
});
