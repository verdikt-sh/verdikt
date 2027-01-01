import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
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
  openApp,
  openOrganization,
  openServerStorage,
  organizationCard,
} from "./server-screen.js";
import { openSessionView } from "./session-screen.js";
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
  await expect(organizationCard(page)).toBeVisible();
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
  { taskId, documents }: { taskId: string; documents: number },
): Promise<void> {
  await expect
    .poll(async () => (await probedTeamBoard(page)).cards)
    .toContainEqual(
      expect.objectContaining({
        taskId,
        documents: expect.objectContaining({ count: documents }),
      }),
    );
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

async function openServerStorageAsMember(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await openOrganization(app, page);
  await page.getByRole("link", { name: "Server storage" }).click();
  await expect(
    page.getByRole("heading", { name: "Server storage", level: 1 }),
  ).toBeVisible();
}

function pendingOf(page: Page, name: string): Locator {
  return page
    .getByRole("rowheader", { name: new RegExp(`^${name}`, "u") })
    .getByText(/^(?:Deletes .+|Changes) on \d+ \w+$/u);
}

async function undoDeletion(
  page: Page,
  kind: "documents" | "comments",
): Promise<void> {
  await page
    .getByRole("button", { name: `Undo the deletion of ${kind}` })
    .click();
  await expect(
    page.getByRole("switch", { name: `Keep ${kind}` }),
  ).toBeChecked();
}

function holdsThePlan(server: RealServer): boolean {
  return server.blobs().some((key) => server.blobContent(key) === PLAN);
}

test("a policy that keeps no document and no comment waits before it deletes, tells the other member when, and is undone", async () => {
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

        await openServerStorage(page);
        await stopKeeping(page, "documents");
        await stopKeeping(page, "comments");
        await expect(pendingOf(page, "Documents")).toBeVisible();

        await openServerStorageAsMember(samApp, samPage);
        await expect(pendingOf(samPage, "Documents")).toBeVisible();
        await expect(pendingOf(samPage, "Comments")).toBeVisible();
        await expect(samPage.getByRole("switch")).toHaveCount(0);
        expect(await sharedNames(server, taskId)).toEqual(SHARED_DOCUMENTS);
        expect(holdsThePlan(server)).toBe(true);

        await undoDeletion(page, "documents");
        await undoDeletion(page, "comments");
        await leaveSettings(samPage);
        await openServerStorageAsMember(samApp, samPage);
        await expect(
          samPage.getByRole("row", { name: /^Documents Yes Forever/u }),
        ).toBeVisible();
        await expect(pendingOf(samPage, "Documents")).toHaveCount(0);
        await leaveSettings(page);
      });

      expect(await sharedNames(server, taskId)).toEqual(SHARED_DOCUMENTS);
      expect(holdsThePlan(server)).toBe(true);
    });
  });
});
