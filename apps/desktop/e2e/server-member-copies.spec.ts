import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { boardColumns, memberTask, openBoard } from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { pdfOf, pngOf, writeTaskFile } from "./drawn-files.js";
import { withApp } from "./launch-app.js";
import {
  copiedFromHeader,
  drawnReader,
  reader,
  tab,
  writeTaskDocument,
} from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { comeToTheFront, openApp, openOrganization } from "./server-screen.js";
import { taskRow } from "./session-status-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Shard the token store";
const OLDER_TITLE = "Rotate the signing keys";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const OLDER_PLAN = ["# The keys", "", "We rotate them weekly.", ""].join("\n");
const NEW_PLAN = ["# The plan", "", "We shard the store by tenant.", ""].join(
  "\n",
);
const DIAGRAM = pngOf(4, 3);
const LARGE_PDF = Buffer.concat([pdfOf(1), Buffer.alloc(3_000_000, " ")]);
const COPIES = "shared-documents";
const READ_ONLY = 0o444;
const TWO_APPS_IN_A_WHILE = 240_000;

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

async function sharedDocumentOf(
  server: RealServer,
  taskId: string,
  name: string,
): Promise<void> {
  await expect
    .poll(async () =>
      rowsOf(await server.dump(), "document").some(
        (row) => row.task_id === taskId && String(row.path).endsWith(name),
      ),
    )
    .toBe(true);
}

function copyFolderOf(userData: string, taskId: string): string | null {
  const root = join(userData, COPIES);
  if (!existsSync(root)) return null;
  for (const org of readdirSync(root)) {
    const folder = join(root, org, taskId);
    if (existsSync(folder)) return folder;
  }
  return null;
}

function copyOf(
  userData: string,
  taskId: string,
  name: string,
): { text: string; mode: number } | null {
  const folder = copyFolderOf(userData, taskId);
  if (folder === null) return null;
  const file = join(folder, name);
  if (!existsSync(file)) return null;
  return {
    text: readFileSync(file, "utf8"),
    mode: statSync(file).mode & 0o777,
  };
}

function copiedBytesOf(
  userData: string,
  taskId: string,
  name: string,
): Buffer | null {
  const folder = copyFolderOf(userData, taskId);
  if (folder === null) return null;
  const file = join(folder, name);
  return existsSync(file) ? readFileSync(file) : null;
}

function samsCard(page: Page, title: string): Locator {
  return boardColumns(page).nth(1).getByRole("link").filter({ hasText: title });
}

async function openTheirPlan(
  page: Page,
  title: string,
  heading: string,
): Promise<void> {
  await openBoard(page);
  await samsCard(page, title).click();
  await memberTask(page)
    .getByRole("list", { name: "Documents" })
    .getByRole("link", { name: /plan\.md/u })
    .click();
  await expect(tab(page, "plan.md")).toHaveAttribute("aria-selected", "true");
  await expect(
    reader(page, "plan.md").getByRole("heading", { level: 1, name: heading }),
  ).toBeVisible();
}

async function archive(page: Page, title: string): Promise<void> {
  await taskRow(page, title).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog", { name: `Archive task “${title}”?` })
    .getByRole("button", { name: /^Archive/u })
    .click();
  await expect(taskRow(page, title)).toHaveCount(0);
}

test("on a real server, a colleague's document I open is kept read-only on this device under its own name, its path copies to a readable file, goes with its archived task, and still opens with the server down", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      await connectAs(sam, samPage, server, MEMBER);
      const older = await createTask(sam, samPage, OLDER_TITLE);
      writeTaskDocument(older.taskFolder, "plan.md", OLDER_PLAN);
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await sharedDocumentOf(server, older.taskId, "plan.md");
      await sharedDocumentOf(server, shared.taskId, "plan.md");

      const myData = test.info().outputPath("me", "user-data");
      await withApp(myData, async (me) => {
        const page = await openApp(me, "light");
        await connectAs(me, page, server, OWNER);

        await openTheirPlan(page, TITLE, "The plan");
        const path = await copiedFromHeader(me, page, "Copy path");
        expect(path.startsWith(join(myData, COPIES))).toBe(true);
        expect(readFileSync(path, "utf8")).toBe(PLAN);
        expect(statSync(path).mode & 0o777).toBe(READ_ONLY);
        await openTheirPlan(page, OLDER_TITLE, "The keys");

        expect(copyOf(myData, shared.taskId, "plan.md")).toEqual({
          text: PLAN,
          mode: READ_ONLY,
        });
        expect(copyOf(myData, older.taskId, "plan.md")).toEqual({
          text: OLDER_PLAN,
          mode: READ_ONLY,
        });

        await comeToTheFront(samPage);
        await archive(samPage, OLDER_TITLE);

        await comeToTheFront(page);
        await expect
          .poll(() => copyFolderOf(myData, older.taskId), { timeout: 30_000 })
          .toBeNull();
        expect(copyOf(myData, shared.taskId, "plan.md")).toEqual({
          text: PLAN,
          mode: READ_ONLY,
        });

        await server.stop();
        await expect(syncStatus(page)).toHaveText("Offline");
        await openTheirPlan(page, TITLE, "The plan");
      });
    });
  });
});

test("on a real server, a colleague's document and image are on this device before I open them, the image shows in the reader, and the document's copy follows its owner's edit", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      await connectAs(sam, samPage, server, MEMBER);
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      writeTaskFile(shared.taskFolder, "diagram.png", DIAGRAM);
      await sharedDocumentOf(server, shared.taskId, "plan.md");
      await sharedDocumentOf(server, shared.taskId, "diagram.png");

      const myData = test.info().outputPath("me", "user-data");
      await withApp(myData, async (me) => {
        const page = await openApp(me, "light");
        await connectAs(me, page, server, OWNER);

        await expect
          .poll(() => copyOf(myData, shared.taskId, "plan.md"), {
            timeout: 30_000,
          })
          .toEqual({ text: PLAN, mode: READ_ONLY });
        await expect
          .poll(
            () =>
              copiedBytesOf(myData, shared.taskId, "diagram.png")?.equals(
                DIAGRAM,
              ) ?? false,
            { timeout: 30_000 },
          )
          .toBe(true);
        await openBoard(page);
        await samsCard(page, TITLE).click();
        await memberTask(page)
          .getByRole("list", { name: "Documents" })
          .getByRole("link", { name: /diagram\.png/u })
          .click();
        await expect(
          drawnReader(page, "diagram.png").getByRole("img", {
            name: "diagram.png",
          }),
        ).toBeVisible();

        await comeToTheFront(samPage);
        writeTaskDocument(shared.taskFolder, "plan.md", NEW_PLAN);

        await comeToTheFront(page);
        await expect
          .poll(() => copyOf(myData, shared.taskId, "plan.md")?.text, {
            timeout: 30_000,
          })
          .toBe(NEW_PLAN);
        expect(copyOf(myData, shared.taskId, "plan.md")?.mode).toBe(READ_ONLY);
      });
    });
  });
});

test("on a real server, a colleague's large document stays there until I point at its card, which says it downloads, then how long it stays, and always keeping the task takes the documents added later", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      await connectAs(sam, samPage, server, MEMBER);
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskFile(shared.taskFolder, "report.pdf", LARGE_PDF);
      await sharedDocumentOf(server, shared.taskId, "report.pdf");

      const myData = test.info().outputPath("me", "user-data");
      await withApp(myData, async (me) => {
        const page = await openApp(me, "light");
        await connectAs(me, page, server, OWNER);
        await openBoard(page);
        const card = samsCard(page, TITLE);
        await expect(card).toContainText(/Not on this \w+ yet/u);
        expect(copiedBytesOf(myData, shared.taskId, "report.pdf")).toBeNull();

        await server.frozen(async () => {
          await card.hover();
          await expect(card).toContainText("Downloading");
        });
        await expect(card).toContainText("Here for 7 days");
        expect(
          copiedBytesOf(myData, shared.taskId, "report.pdf")?.equals(LARGE_PDF),
        ).toBe(true);

        await card.click();
        const documents = memberTask(page).getByRole("list", {
          name: "Documents",
        });
        await expect(documents).toContainText("Here for 7 days");
        await memberTask(page)
          .getByRole("button", { name: /^Always keep on/u })
          .click();
        await expect(documents).toContainText("Always kept on");
        await openBoard(page);

        await comeToTheFront(samPage);
        writeTaskFile(shared.taskFolder, "annex.pdf", LARGE_PDF);
        await sharedDocumentOf(server, shared.taskId, "annex.pdf");

        await comeToTheFront(page);
        await expect
          .poll(
            () =>
              copiedBytesOf(myData, shared.taskId, "annex.pdf")?.length ?? 0,
            { timeout: 30_000 },
          )
          .toBe(LARGE_PDF.length);
        await expect(card).toContainText("Always kept on");
        await card.click();
        await expect(
          documents.getByRole("listitem").filter({ hasText: "annex.pdf" }),
        ).toContainText("Always kept on");
      });
    });
  });
});
