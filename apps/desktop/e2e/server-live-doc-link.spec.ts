import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import {
  board,
  boardCards,
  breadcrumb,
  memberTask,
  openBoard,
} from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  copiedFromHeader,
  reader,
  tab,
  taskDocumentRow,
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
  commandMenu,
  followLink,
  openApp,
  openOrganization,
  pasteInCommandMenu,
} from "./server-screen.js";
import { openSessionView } from "./session-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Shard the token store";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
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

async function sharedPlanOf(server: RealServer, taskId: string): Promise<void> {
  await expect
    .poll(async () =>
      rowsOf(await server.dump(), "document").some(
        (row) => row.task_id === taskId && String(row.path).endsWith("plan.md"),
      ),
    )
    .toBe(true);
}

test("on a real server, the link a member copies on their plan opens its server page, whose app link opens the plan for a colleague, and so does ⌘K", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedPlanOf(server, shared.taskId);

      await openSessionView(samPage, shared, TITLE);
      await taskDocumentRow(samPage, "plan.md").getByRole("link").click();
      await expect(tab(samPage, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const link = await copiedFromHeader(sam, samPage, "Copy link");
      expect(link).toMatch(
        new RegExp(`^${server.origin}/d/${shared.taskId}/.+/plan\\.md$`, "u"),
      );

      const page = await fetch(link);
      expect(page.status).toBe(200);
      expect(page.headers.get("set-cookie")).toBeNull();
      const appLink = await server.appLinkOf(link);

      await withApp(test.info().outputPath("me", "user-data"), async (me) => {
        const myPage = await openApp(me, "light");
        await connectAs(me, myPage, server, OWNER);
        await openBoard(myPage);
        await expect(
          boardCards(myPage).filter({ hasText: TITLE }),
        ).toContainText("document");

        await comeToTheFront(myPage);
        expect(await followLink(me, appLink)).toBe(true);

        await expect(myPage).toHaveURL(
          new RegExp(`/board/tasks/${shared.taskId}\\?`, "u"),
        );
        await expect(
          memberTask(myPage).getByRole("heading", { level: 1, name: TITLE }),
        ).toBeVisible();
        await expect(tab(myPage, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(
          reader(myPage, "plan.md").getByRole("heading", {
            level: 1,
            name: "The plan",
          }),
        ).toBeVisible();

        await breadcrumb(myPage).getByRole("link", { name: "Board" }).click();
        await expect(board(myPage)).toBeVisible();
        const pasted = await pasteInCommandMenu(me, myPage, link);
        await expect(pasted.getByRole("option")).toContainText(`· ${TITLE}`);
        await expect(pasted.getByRole("option")).toContainText("Open document");
        await myPage.keyboard.press("Enter");
        await expect(commandMenu(myPage)).toBeHidden();
        await expect(myPage).toHaveURL(
          new RegExp(`/board/tasks/${shared.taskId}\\?`, "u"),
        );
        await expect(tab(myPage, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });
    });
  });
});
