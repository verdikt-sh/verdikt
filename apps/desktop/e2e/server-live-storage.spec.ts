import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  installHostClientProbe,
  probedTeamBoard,
  probedTeamTask,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import {
  openFiles,
  tab,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";
import {
  connectTo,
  ORGANIZATION,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization, openSpaceMenu } from "./server-screen.js";
import { openSessionView, sessionRow } from "./session-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Throttle the tokens";
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const SHARED_DOCUMENTS = ["plan.md", "task.md"];
const QUOTE = "throttle every token";
const BODY = "Per key, or per route too?";
const COMMENT_COUNTER = "1 comment on this passage";
const TWO_APPS_AT_ONCE = 240_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function connectedPage(
  app: ElectronApplication,
  {
    server,
    account,
  }: { server: RealServer; account: { email: string; password: string } },
): Promise<Page> {
  const page = await openApp(app, "light");
  await openOrganization(app, page);
  await connectTo(page, server, account);
  await expect(page.getByLabel("Organization", { exact: true })).toBeVisible();
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
  return page;
}

async function sharedPath(server: RealServer, taskId: string): Promise<string> {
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

async function sharedNames(
  server: RealServer,
  taskId: string,
): Promise<string[]> {
  return rowsOf(await server.dump(), "document")
    .filter((row) => row.task_id === taskId)
    .map((row) => basename(String(row.path)))
    .toSorted();
}

async function samComments(
  server: RealServer,
  { token, taskId, path }: { token: string; taskId: string; path: string },
): Promise<void> {
  const now = new Date().toISOString();
  const row = {
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    visibility: "organization",
  };
  const threadId = randomUUID();
  await server.pushAs(token, randomUUID(), [
    {
      id: 1,
      name: "commentThread.save",
      args: {
        ...row,
        id: threadId,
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
        threadId,
        body: BODY,
        editedAt: null,
      },
    },
  ]);
}

async function expectSharedWithSam(
  page: Page,
  shared: { taskId: string; documents: number },
): Promise<void> {
  await expect
    .poll(async () => (await probedTeamBoard(page)).cards)
    .toContainEqual(expect.objectContaining(shared));
}

async function stopKeeping(
  page: Page,
  kind: "documents" | "comments",
): Promise<void> {
  const keep = page.getByRole("switch", { name: `Keep ${kind}` });
  await keep.click();
  const dialog = page.getByRole("dialog", { name: `Stop keeping ${kind}?` });
  await dialog.getByRole("button", { name: /^Delete and apply/u }).click();
  await expect(dialog).toHaveCount(0);
  await expect(keep).not.toBeChecked();
  await expect(page.getByRole("row").filter({ has: keep })).toHaveAttribute(
    "aria-busy",
    "false",
  );
}

async function openStorage(page: Page): Promise<void> {
  const menu = await openSpaceMenu(page, ORGANIZATION);
  await menu.getByRole("menuitem", { name: /^Insights/u }).click();
  await page
    .getByRole("main", { name: "Insights" })
    .getByRole("tab", { name: "Storage" })
    .click();
}

function holdsThePlan(server: RealServer): boolean {
  return server.blobs().some((key) => server.blobContent(key) === PLAN);
}

test("a policy that keeps no document and no comment takes them from the server and from the other member, and leaves the author their file", async () => {
  test.setTimeout(TWO_APPS_AT_ONCE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    const samToken = await server.accept(
      await server.createInvitation(ownerToken),
      MEMBER,
    );

    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await connectedPage(app, { server, account: OWNER });
      const created = await createTask(app, page, TITLE);
      const { taskId } = created;
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      const path = await sharedPath(server, taskId);
      await samComments(server, { token: samToken, taskId, path });
      await openSessionView(page, created, TITLE);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      const counter = taskPanel(page).getByRole("button", {
        name: COMMENT_COUNTER,
      });
      await expect(counter).toBeVisible();

      await withApp(test.info().outputPath("sam-data"), async (samApp) => {
        const samPage = await connectedPage(samApp, {
          server,
          account: MEMBER,
        });
        await installHostClientProbe(samPage, test.info().outputPath("probe"));
        await expectSharedWithSam(samPage, {
          taskId,
          documents: SHARED_DOCUMENTS.length,
        });
        await expect
          .poll(
            async () =>
              (await probedTeamTask(samPage, taskId))?.documents ?? [],
          )
          .toContainEqual(expect.objectContaining({ path, openComments: 1 }));
        expect(await sharedNames(server, taskId)).toEqual(SHARED_DOCUMENTS);
        expect(holdsThePlan(server)).toBe(true);

        await openStorage(page);
        await stopKeeping(page, "documents");
        await stopKeeping(page, "comments");

        await expectSharedWithSam(samPage, {
          taskId,
          documents: 0,
        });
      });

      await expect.poll(() => holdsThePlan(server)).toBe(false);
      await sessionRow(page, TITLE).click();
      const planTab = tab(page, "plan.md");
      await planTab.hover();
      await openFiles(page).getByLabel("Close plan.md").click();
      await expect(planTab).toHaveCount(0);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(openFiles(page)).toContainText("plan.md");
      await expect(taskPanel(page)).toContainText(
        "We throttle every token by key.",
      );
      await expect(counter).toHaveCount(0);
      expect(readFileSync(join(created.taskFolder, "plan.md"), "utf8")).toBe(
        PLAN,
      );
    });
  });
});
