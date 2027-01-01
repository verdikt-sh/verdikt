import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import type { SendRule } from "@repo/server-contract/send-rule";
import { storagePoliciesSchema } from "@repo/server-contract/storage.contract";

import {
  cleanCreatedTasks,
  createTask,
  type CreatedTask,
} from "./created-task.js";
import { withApp } from "./launch-app.js";
import { taskDocumentRow, writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  APP_URL,
  openApp,
  openOrganization,
  openServerStorage,
  organizationCard,
} from "./server-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Throttle the tokens";
const PLAN = "# The plan\n\nWe throttle every token by key.\n";
const LATER = "# Later\n\nPer route too.\n";
const PRIVATE = "# Notes\n\nOnly for me.\n";
const LONG = 240_000;

type Account = { email: string; password: string };

useRealPostgres();

test.beforeEach(() => {
  test.setTimeout(LONG);
});

test.afterEach(() => {
  cleanCreatedTasks();
});

async function connectedPage(
  app: ElectronApplication,
  { server, account }: { server: RealServer; account: Account },
): Promise<Page> {
  const page = await openApp(app, "light");
  await openOrganization(app, page);
  await connectTo(page, server, account);
  await expect(organizationCard(page)).toBeVisible();
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
  return page;
}

function setDocumentsRule(
  server: RealServer,
  token: string,
  asked: { rule: SendRule; revision: number },
): Promise<void> {
  return server.setRuleAs(token, {
    path: "sending/rules",
    rule: { kind: "documents", ...asked },
  });
}

async function documentsRevision(
  server: RealServer,
  token: string,
): Promise<number> {
  const response = await fetch(`${server.origin}/api/v1/storage/policies`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const { kinds } = storagePoliciesSchema.parse(await response.json());
  const documents = kinds.find(({ kind }) => kind === "documents");
  return documents?.policy.revision ?? 0;
}

async function openNorthwindStorage(page: Page): Promise<void> {
  await page.goto(`${APP_URL}settings/storage`);
  const northwind = page.getByRole("radio", { name: "Northwind", exact: true });
  await northwind.click();
  await expect(northwind).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Sent to Northwind" }),
  ).toBeVisible();
}

async function backToTheTask(
  page: Page,
  { taskId, sessionId }: CreatedTask,
): Promise<void> {
  await page.goto(`${APP_URL}tasks/${taskId}/sessions/${sessionId}`);
}

async function sentNames(
  server: RealServer,
  taskId: string,
): Promise<string[]> {
  return rowsOf(await server.dump(), "document")
    .filter((row) => row.task_id === taskId && row.deleted_at === null)
    .map((row) => String(row.path).split("/").at(-1) ?? "")
    .toSorted();
}

function holds(server: RealServer, text: string): boolean {
  return server.blobs().some((key) => server.blobContent(key) === text);
}

async function expectOnServer(server: RealServer, text: string): Promise<void> {
  await expect.poll(() => holds(server, text)).toBe(true);
}

test("an admin requires the documents: the member who kept them sees the lock, and they are sent", async () => {
  await withRealServer(async (server) => {
    const owner = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(owner), MEMBER);
    await setDocumentsRule(server, owner, { rule: "choice", revision: 0 });

    await withApp(test.info().outputPath("sam-data"), async (samApp) => {
      const sam = await connectedPage(samApp, { server, account: MEMBER });
      await openNorthwindStorage(sam);
      const choice = sam.getByRole("combobox", {
        name: "Documents",
        exact: true,
      });
      await choice.click();
      await sam
        .getByRole("option", { name: "Do not send", exact: true })
        .click();
      await expect(choice).toHaveText("Do not send");
      await sam.keyboard.press("Escape");

      const created = await createTask(samApp, sam, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      await expect
        .poll(async () =>
          rowsOf(await server.dump(), "task").map(({ id }) => id),
        )
        .toContain(created.taskId);
      await expect(syncStatus(sam)).toHaveText("Synced");
      expect(holds(server, PLAN)).toBe(false);

      await withApp(test.info().outputPath("owner-data"), async (app) => {
        const page = await connectedPage(app, { server, account: OWNER });
        await openServerStorage(page);
        await page
          .getByRole("radiogroup", { name: "Documents" })
          .getByRole("radio", { name: "Required" })
          .click();
        const dialog = page.getByRole("dialog", {
          name: "Require documents?",
        });
        await expect(dialog).toContainText(
          "What members already have is sent too, except the documents of archived tasks that were never sent.",
        );
        await dialog.getByRole("button", { name: /^Require/u }).click();
        await expect(
          page
            .getByRole("radiogroup", { name: "Documents" })
            .getByRole("radio", { name: "Required" }),
        ).toBeChecked();

        await page.getByRole("link", { name: "See usage in Insights" }).click();
        const usage = page.getByRole("main", { name: "Insights" });
        await expect(
          usage
            .getByRole("table", { name: "Who sends what" })
            .getByRole("row", { name: /^Documents/u }),
        ).toContainText("Required");
        await expect(usage.getByRole("switch")).toHaveCount(0);
        await expect(usage.getByRole("combobox")).toHaveCount(1);
      });

      await openNorthwindStorage(sam);
      await expect(
        sam.getByText("Required by Northwind").first(),
      ).toBeVisible();
      await expect(choice).toHaveCount(0);
      await expectOnServer(server, PLAN);
    });
  });
});

test("documents a server does not accept stay on the device, and Storage says so", async () => {
  await withRealServer(async (server) => {
    const owner = await server.createOwner(OWNER);
    await setDocumentsRule(server, owner, { rule: "never", revision: 0 });
    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await connectedPage(app, { server, account: OWNER });
      const created = await createTask(app, page, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      await openNorthwindStorage(page);
      await expect(page.getByText("Not accepted by Northwind")).toBeVisible();
      await backToTheTask(page, created);
      await expect(syncStatus(page)).toHaveText("Synced");
      expect(await sentNames(server, created.taskId)).toEqual([]);

      await setDocumentsRule(server, owner, { rule: "choice", revision: 1 });
      await openNorthwindStorage(page);
      await expect(
        page.getByRole("combobox", { name: "Documents", exact: true }),
      ).toBeVisible();
      await expectOnServer(server, PLAN);
    });
  });
});

test("a document a rule never sends stays on the device while the others go", async () => {
  await withRealServer(async (server) => {
    const owner = await server.createOwner(OWNER);
    await setDocumentsRule(server, owner, { rule: "choice", revision: 0 });
    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await connectedPage(app, { server, account: OWNER });
      await openNorthwindStorage(page);
      await page.getByRole("button", { name: "Add a rule…" }).click();
      const dialog = page.getByRole("dialog", { name: "Add a rule" });
      await dialog.getByRole("combobox", { name: "Do" }).click();
      await page.getByRole("option", { name: "Never send" }).click();
      await dialog
        .getByRole("textbox", { name: "Name or pattern" })
        .fill("private.md");
      await dialog.getByRole("button", { name: /^Add rule/u }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText("Never sent.")).toBeVisible();
      await page.keyboard.press("Escape");

      const created = await createTask(app, page, TITLE);
      writeTaskDocument(created.taskFolder, "private.md", PRIVATE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);

      await expectOnServer(server, PLAN);
      await expect(syncStatus(page)).toHaveText("Synced");
      expect(holds(server, PRIVATE)).toBe(false);
      expect(await sentNames(server, created.taskId)).not.toContain(
        "private.md",
      );
    });
  });
});

test("a kind set to stop when full keeps what it has, holds what is new, says so, and sends it once there is room", async () => {
  await withRealServer(async (server) => {
    const owner = await server.createOwner(OWNER);
    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await connectedPage(app, { server, account: OWNER });
      const created = await createTask(app, page, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      await expectOnServer(server, PLAN);

      const limits = {
        kind: "documents",
        keep: true,
        maxAgeDays: null,
        afterArchiveDays: null,
        whenFull: "stop",
        confirmed: true,
      };
      await server.setRuleAs(owner, {
        path: "storage/policy",
        rule: {
          ...limits,
          maxBytes: 1,
          revision: await documentsRevision(server, owner),
        },
      });
      await openNorthwindStorage(page);
      const full = page.getByText(/Northwind's server is full$/u);
      await expect(full).toBeVisible({ timeout: 60_000 });

      await backToTheTask(page, created);
      await expect(taskDocumentRow(page, "plan.md")).toBeVisible();
      writeTaskDocument(created.taskFolder, "later.md", LATER);
      await expect(taskDocumentRow(page, "later.md")).toBeVisible();
      await expect(async () => {
        await openNorthwindStorage(page);
        await expect(full).toHaveText("1 kB wait: Northwind's server is full", {
          timeout: 2_000,
        });
      }).toPass({ timeout: 60_000 });
      expect(holds(server, PLAN)).toBe(true);
      expect(holds(server, LATER)).toBe(false);

      await server.setRuleAs(owner, {
        path: "storage/policy",
        rule: {
          ...limits,
          maxBytes: null,
          revision: await documentsRevision(server, owner),
        },
      });
      await expectOnServer(server, LATER);
      await openNorthwindStorage(page);
      await expect(full).toHaveCount(0);
    });
  });
});
