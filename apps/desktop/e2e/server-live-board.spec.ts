import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  board,
  boardColumns,
  memberTask,
  myColumn,
  openBoard,
} from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  commentComposer,
  commentThread,
  reader,
  selectionBubble,
  selectPassage,
  tab,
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
import { comeToTheFront, openApp, openOrganization } from "./server-screen.js";
import { openSessionView, sessionTerminal } from "./session-screen.js";
import {
  leaveSettings,
  memberOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const MY_TITLE = "Throttle the tokens";
const OLDER_TITLE = "Rotate the signing keys";
const TITLE = "Shard the token store";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const QUOTE = "shard the store";
const BODY = "By key, or by tenant?";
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

async function firstShareDone(
  server: RealServer,
  taskIds: readonly string[],
): Promise<void> {
  for (const taskId of taskIds) {
    await sharedDocumentOf(server, taskId, "task.md");
  }
}

function samsCards(page: Page): Locator {
  return boardColumns(page).nth(1).getByRole("link");
}

test("on a real server, the Board lists me first then the colleague by last change, opens both our tasks, and my comment on their document reaches their app and their card", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const older = await createTask(sam, samPage, OLDER_TITLE);
      const shared = await createTask(sam, samPage, TITLE);
      await connectAs(sam, samPage, server, MEMBER);
      await firstShareDone(server, [older.taskId, shared.taskId]);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await sharedDocumentOf(server, shared.taskId, "plan.md");

      await withApp(test.info().outputPath("me", "user-data"), async (me) => {
        const page = await openApp(me, "light");
        const mine = await createTask(me, page, MY_TITLE);
        await connectAs(me, page, server, OWNER);
        await openSessionView(page, mine, MY_TITLE);

        await openBoard(page);
        await expect(boardColumns(page)).toHaveCount(2);
        await expect(boardColumns(page).first()).toHaveAttribute(
          "aria-label",
          /\(you\)$/u,
        );
        await expect(boardColumns(page).nth(1)).toHaveAttribute(
          "aria-label",
          "Sam",
        );
        await expect(samsCards(page)).toHaveCount(2);
        await expect(samsCards(page).first()).toContainText(TITLE);
        await expect(samsCards(page).nth(1)).toContainText(OLDER_TITLE);

        await myColumn(page).getByRole("link").first().click();
        await expect(page).toHaveURL(
          new RegExp(`/tasks/${mine.taskId}/sessions/${mine.sessionId}$`, "u"),
        );

        await openBoard(page);
        await samsCards(page).filter({ hasText: TITLE }).click();
        await expect(page).toHaveURL(
          new RegExp(`/board/tasks/${shared.taskId}$`, "u"),
        );
        await expect(
          memberTask(page).getByRole("heading", { level: 1, name: TITLE }),
        ).toBeVisible();
        await expect(sessionTerminal(page)).toHaveCount(0);

        await memberTask(page)
          .getByRole("list", { name: "Documents" })
          .getByRole("link", { name: /plan\.md/u })
          .click();
        await expect(tab(page, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        const shown = reader(page, "plan.md");
        await expect(
          shown.getByRole("heading", { level: 1, name: "The plan" }),
        ).toBeVisible();
        await expect(
          taskPanel(page).getByRole("img", {
            name: /^From .+'s session · Read only$/u,
          }),
        ).toBeVisible();

        await selectPassage(page, { scope: shown, from: "shard", to: "store" });
        await selectionBubble(page).click();
        const composer = commentComposer(page);
        await expect(
          composer.getByRole("textbox", { name: "Comment" }),
        ).toBeFocused();
        await page.keyboard.type(BODY);
        await page.keyboard.press("ControlOrMeta+Enter");
        await expect(composer).toBeHidden();

        const marie = memberOf(await server.dump(), OWNER.email);
        await expect
          .poll(async () =>
            rowsOf(await server.dump(), "comment_thread")
              .filter(({ task_id }) => task_id === shared.taskId)
              .map(({ owner, resolved_at }) => ({ owner, resolved_at })),
          )
          .toEqual([{ owner: marie, resolved_at: null }]);

        await comeToTheFront(samPage);
        await openSessionView(samPage, shared, TITLE);
        await taskDocumentRow(samPage, "plan.md").getByRole("link").click();
        await expect(tab(samPage, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        const counter = taskPanel(samPage).getByRole("button", {
          name: "1 comment on this passage",
        });
        await expect(counter).toBeVisible();
        await counter.click();
        const thread = commentThread(samPage, QUOTE);
        await expect(thread.getByText(BODY)).toBeVisible();
        await expect(thread.getByText("Marie", { exact: true })).toBeVisible();

        await comeToTheFront(page);
        await openBoard(page);
        await expect(
          board(page)
            .getByRole("listitem")
            .filter({ hasText: TITLE })
            .getByRole("img", { name: "1 open comment" }),
        ).toBeVisible();
      });
    });
  });
});
