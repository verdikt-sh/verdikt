import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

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
import { openApp, openOrganization } from "./server-screen.js";
import { openSessionView } from "./session-screen.js";
import {
  leaveSettings,
  memberOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Throttle the tokens";
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const QUOTE = "throttle every token";
const BODY = "Per key, or per route too?";
const THREAD_ID = randomUUID();
const SAM_MAC = randomUUID();
const TWO_MEMBERS_IN_A_WHILE = 120_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function sharedPlan(server: RealServer, taskId: string): Promise<string> {
  let path = "";
  await expect
    .poll(async () => {
      const plan = rowsOf(await server.dump(), "document").find(
        (row) => row.task_id === taskId && String(row.path).endsWith("plan.md"),
      );
      path = plan === undefined ? "" : String(plan.path);
      return path;
    })
    .not.toBe("");
  return path;
}

async function samComments(
  server: RealServer,
  { token, taskId, path }: { token: string; taskId: string; path: string },
): Promise<void> {
  const now = new Date().toISOString();
  const row = { createdAt: now, updatedAt: now, deletedAt: null };
  await server.pushAs(token, SAM_MAC, [
    {
      id: 1,
      name: "commentThread.save",
      args: {
        ...row,
        id: THREAD_ID,
        visibility: "organization",
        taskId,
        path,
        anchor: { unit: "block", exact: QUOTE, prefix: null, suffix: null },
        resolvedAt: null,
        resolvedBy: null,
      },
    },
    {
      id: 2,
      name: "comment.save",
      args: {
        ...row,
        id: randomUUID(),
        visibility: "organization",
        threadId: THREAD_ID,
        body: BODY,
        editedAt: null,
      },
    },
  ]);
}

test("a thread another member opens on my document shows with their name, and my resolution of it reaches the server", async () => {
  test.setTimeout(TWO_MEMBERS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    const samToken = await server.accept(
      await server.createInvitation(ownerToken),
      MEMBER,
    );

    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      const created = await createTask(app, page, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      const path = await sharedPlan(server, created.taskId);

      await samComments(server, {
        token: samToken,
        taskId: created.taskId,
        path,
      });

      await openSessionView(page, created, TITLE);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(openFiles(page)).toContainText("plan.md");
      const counter = taskPanel(page).getByRole("button", {
        name: "1 comment on this passage",
      });
      await expect(counter).toBeVisible();
      await counter.click();
      const thread = commentThread(page, QUOTE);
      await expect(thread.getByText(BODY)).toBeVisible();
      await expect(thread.getByText("Sam", { exact: true })).toBeVisible();

      await thread.getByRole("button", { name: "Resolve" }).click();

      await expect(thread).toBeHidden();
      const members = await server.dump();
      const me = memberOf(members, OWNER.email);
      const sam = memberOf(members, MEMBER.email);
      await expect
        .poll(async () =>
          rowsOf(await server.dump(), "comment_thread")
            .filter(({ id }) => id === THREAD_ID)
            .map(({ owner, resolved_by }) => ({ owner, resolved_by })),
        )
        .toEqual([{ owner: sam, resolved_by: me }]);
    });
  });
});
