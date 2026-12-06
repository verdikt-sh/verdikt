import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { board, boardColumns, memberTask, openBoard } from "./board-screen.js";
import {
  cleanCreatedTasks,
  createTask,
  worktreeOnceAdded,
} from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { createGitRepo, git } from "./git-repo.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pickFolderWith,
  submitSession,
} from "./new-task-screen.js";
import {
  commentComposer,
  commentThread,
  openFiles,
  reader,
  selectionBubble,
  selectPassage,
  tab,
  taskDocumentList,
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
  APP_URL,
  comeToTheFront,
  commandMenu,
  openApp,
  openOrganization,
} from "./server-screen.js";
import {
  openSessionView,
  resumeButton,
  sessionOffBar,
  sessionRow,
} from "./session-screen.js";
import { markUnreadItem, showTaskView } from "./session-status-screen.js";
import { sidebarTaskRow } from "./sidebar-screen.js";
import {
  leaveSettings,
  memberOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const MY_TITLE = "Throttle the tokens";
const TITLE = "Shard the token store";
const OTHER_TITLE = "Rotate the signing keys";
const ORIGIN = "https://github.com/northwind/platform.git";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const NEW_PLAN = ["# The plan", "", "We shard the store by tenant.", ""].join(
  "\n",
);
const NOTES = ["# Notes", "", "Keys rotate weekly.", ""].join("\n");
const REVIEWED_PLAN = [
  "# The plan",
  "",
  "We shard the store by key.",
  "",
  "Each shard keeps its own index.",
  "",
].join("\n");
const MY_PLAN = ["# My plan", "", "Tokens expire after an hour.", ""].join(
  "\n",
);
const MY_QUOTE = "shard the store";
const MY_BODY = "By key, or by tenant?";
const THEIR_QUOTE = "its own index";
const THEIR_BODY = "One index per shard, rebuilt nightly.";
const SESSION_PROMPT = "Read their plan";
const READ_ONLY = 0o444;
const TWO_APPS_IN_A_WHILE = 240_000;

useRealPostgres();

const folders: string[] = [];

test.afterEach(() => {
  cleanCreatedTasks();
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

function cloneOfOrigin(name: string): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-")));
  folders.push(folder);
  const repo = createGitRepo(join(folder, name));
  git(repo, "remote", "add", "origin", ORIGIN);
  return repo;
}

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

function byName(left: string, right: string): number {
  return left.localeCompare(right);
}

async function sharedOf(
  server: RealServer,
  taskId: string,
  names: readonly string[],
): Promise<void> {
  await expect
    .poll(async () =>
      rowsOf(await server.dump(), "document")
        .filter((row) => row.task_id === taskId)
        .map((row) => String(row.path).split("/").at(-1))
        .filter(
          (name): name is string => name !== undefined && names.includes(name),
        )
        .toSorted(byName),
    )
    .toEqual(names.toSorted(byName));
}

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => statSync(join(folder, path)).isFile())
    .toSorted(byName);
}

function lockedFolderOf(worktree: string, taskFolder: string): string {
  return join(worktree, ".verdikt", "tasks", basename(taskFolder));
}

function copiesIn(
  worktree: string,
  taskFolder: string,
): Record<string, string> {
  const root = lockedFolderOf(worktree, taskFolder);
  const copies: Record<string, string> = {};
  for (const path of filesUnder(root)) {
    if (path === ".gitignore") continue;
    const name = path.split("/").at(-1) ?? path;
    copies[name] = readFileSync(join(root, path), "utf8");
  }
  return copies;
}

function modesIn(worktree: string, taskFolder: string): number[] {
  const root = lockedFolderOf(worktree, taskFolder);
  return filesUnder(root)
    .filter((path) => path !== ".gitignore")
    .map((path) => statSync(join(root, path)).mode & 0o777);
}

async function expectNoNewSessionIn(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await sendKeys(app, shortcut("command-menu"));
  const menu = commandMenu(page);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("option", { name: /New task/u })).toHaveCount(1);
  await expect(menu.getByRole("option", { name: /New session/u })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

function taskRow(page: Page, title: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: title, exact: true });
}

function memberTaskLink(page: Page, title: string): Locator {
  return board(page).getByRole("link").filter({ hasText: title });
}

async function worktreeIn(repo: string, taskId: string): Promise<string> {
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(repo, taskId);
      return worktree;
    })
    .not.toBe("");
  return worktree;
}

async function expectOwnTaskUntouched(page: Page): Promise<void> {
  await showTaskView(page, TITLE);
  await expect(
    page.getByRole("region", { name: /^Pick up .+ task$/u }),
  ).toHaveCount(0);
  await expect(page.getByText("Picked up", { exact: true })).toHaveCount(0);
}

function taskView(page: Page): Locator {
  return page.getByRole("main", { name: "Task", exact: true });
}

function turnButton(page: Page, name: "Turn off" | "Turn on"): Locator {
  return taskView(page).getByRole("button", { name, exact: true });
}

function documentLink(scope: Locator, name: string): Locator {
  return scope
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ has: scope.page().getByText(name, { exact: true }) })
    .getByRole("link");
}

async function expectDocuments(
  scope: Locator,
  names: readonly string[],
): Promise<void> {
  await expect(
    scope.getByRole("list", { name: "Documents" }).getByRole("listitem"),
  ).toHaveCount(names.length);
  for (const name of names) {
    await expect(documentLink(scope, name)).toHaveCount(1);
  }
}

function creatorOf(scope: Locator): Locator {
  return scope.getByRole("img", { name: /^Created by Sam/u });
}

function rowMenu(page: Page): Locator {
  return page.getByRole("menu");
}

function menuItem(page: Page, name: string): Locator {
  return rowMenu(page).getByRole("menuitem", { name, exact: true });
}

async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(rowMenu(page)).toBeHidden();
}

async function pickUp(
  page: Page,
  { repo, taskId, title }: { repo: string; taskId: string; title: string },
): Promise<void> {
  await openBoard(page);
  await memberTaskLink(page, title).click();
  await expect(page).toHaveURL(
    new RegExp(`/board/tasks/${taskId}(?:\\?.*)?$`, "u"),
  );
  await memberTask(page)
    .getByRole("region", { name: /^Pick up .+ task$/u })
    .getByRole("button", { name: basename(repo), exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`app/tasks/${taskId}(?:\\?.*)?$`, "u"),
  );
}

async function commentOnPassage(
  page: Page,
  {
    name,
    from,
    to,
    body,
  }: { name: string; from: string; to: string; body: string },
): Promise<void> {
  await selectPassage(page, { scope: reader(page, name), from, to });
  await selectionBubble(page).click();
  const composer = commentComposer(page);
  await expect(
    composer.getByRole("textbox", { name: "Comment" }),
  ).toBeFocused();
  await page.keyboard.type(body);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(composer).toBeHidden();
}

async function threadsOn(
  server: RealServer,
  taskId: string,
  count: number,
): Promise<void> {
  await expect
    .poll(async () =>
      rowsOf(await server.dump(), "comment_thread").filter(
        ({ task_id }) => task_id === taskId,
      ),
    )
    .toHaveLength(count);
}

async function expectShownDocument(
  page: Page,
  { name, heading }: { name: string; heading: string },
): Promise<void> {
  await expect(openFiles(page).getByRole("tab")).toHaveText([name]);
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(
    reader(page, name).getByRole("heading", { level: 1, name: heading }),
  ).toBeVisible();
  await expect(taskPanel(page).getByText(/is not in this task$/u)).toHaveCount(
    0,
  );
}

async function expectNoTabs(page: Page): Promise<void> {
  await expect(openFiles(page).getByRole("tab")).toHaveCount(0);
  await expect(page.getByText(/is not in this task$/u)).toHaveCount(0);
}

function hashOf(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

async function documentRowOf(
  server: RealServer,
  taskId: string,
  name: string,
): Promise<Record<string, unknown>> {
  const row = rowsOf(await server.dump(), "document").find(
    (candidate) =>
      candidate.task_id === taskId && String(candidate.path).endsWith(name),
  );
  if (row === undefined) throw new Error(`no ${name} on the server`);
  return row;
}

async function hashOnServer(
  server: RealServer,
  taskId: string,
  text: string,
): Promise<void> {
  await expect
    .poll(
      async () => (await documentRowOf(server, taskId, "plan.md")).content_hash,
    )
    .toBe(hashOf(text));
}

test("on a real server, a member task picked up keeps its id, gets read-only copies of their documents in a worktree of mine, follows their changes, and leaves no trace on the server", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      writeTaskDocument(shared.taskFolder, "notes.md", NOTES);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, shared.taskId, ["notes.md", "plan.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          const { repo } = await createTask(me, page, MY_TITLE);
          await connectAs(me, page, server, OWNER);

          await openBoard(page);
          await boardColumns(page)
            .nth(1)
            .getByRole("link")
            .filter({ hasText: TITLE })
            .click();
          await expect(page).toHaveURL(
            new RegExp(`/board/tasks/${shared.taskId}$`, "u"),
          );
          const card = memberTask(page).getByRole("region", {
            name: /^Pick up .+ task$/u,
          });
          await card
            .getByRole("button", { name: basename(repo), exact: true })
            .click();
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${shared.taskId}$`, "u"),
          );
          await expect(taskRow(page, TITLE)).toBeVisible();
          await expect(
            page
              .getByRole("tree", { name: "Tasks" })
              .getByText("Picked up", { exact: true }),
          ).toBeVisible();

          let worktree = "";
          await expect
            .poll(() => {
              worktree = worktreeOnceAdded(repo, shared.taskId);
              return worktree;
            })
            .not.toBe("");
          await expect
            .poll(() => copiesIn(worktree, shared.taskFolder))
            .toMatchObject({ "notes.md": NOTES, "plan.md": PLAN });
          expect(
            modesIn(worktree, shared.taskFolder).every(
              (mode) => mode === READ_ONLY,
            ),
          ).toBe(true);

          await comeToTheFront(samPage);
          writeTaskDocument(shared.taskFolder, "plan.md", NEW_PLAN);
          rmSync(join(shared.taskFolder, "notes.md"));
          await sharedOf(server, shared.taskId, ["plan.md"]);

          await expect
            .poll(() => copiesIn(worktree, shared.taskFolder), {
              timeout: 30_000,
            })
            .toMatchObject({ "plan.md": NEW_PLAN });
          expect(copiesIn(worktree, shared.taskFolder)).not.toHaveProperty(
            "notes.md",
          );
          expect(
            modesIn(worktree, shared.taskFolder).every(
              (mode) => mode === READ_ONLY,
            ),
          ).toBe(true);

          expect(
            rowsOf(await server.dump(), "task").filter(
              (row) => row.id === shared.taskId,
            ),
          ).toHaveLength(1);

          await expectOwnTaskUntouched(samPage);
        },
        { env: fakeClaude() },
      );
    });
  });
});

test("on a real server, a member task whose repository I have not added offers to clone and add it, picks itself up once added, and the next one names that repository straight away", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const upstream = cloneOfOrigin("platform");
      await openNewTask(sam, samPage);
      await addGitRepository(sam, samPage, upstream);
      const first = await createTask(sam, samPage, TITLE, { repo: upstream });
      writeTaskDocument(first.taskFolder, "plan.md", PLAN);
      const second = await createTask(sam, samPage, OTHER_TITLE, {
        repo: upstream,
      });
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, first.taskId, ["plan.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          await connectAs(me, page, server, OWNER);

          await openBoard(page);
          await memberTaskLink(page, TITLE).click();
          const card = memberTask(page).getByRole("region", {
            name: /^Pick up .+ task$/u,
          });
          const add = card.getByRole("button", { name: "Add a repository…" });
          await expect(add).toBeVisible();
          await expect(card.getByRole("listitem")).toHaveCount(1);
          await expect(
            card.getByText("git clone https://github.com/northwind/platform", {
              exact: true,
            }),
          ).toBeVisible();

          const mine = cloneOfOrigin("token-store");
          await pickFolderWith(me, mine);
          await add.click();
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${first.taskId}$`, "u"),
          );
          await expect(taskRow(page, TITLE)).toBeVisible();
          const worktree = await worktreeIn(mine, first.taskId);
          await expect
            .poll(() => copiesIn(worktree, first.taskFolder))
            .toMatchObject({ "plan.md": PLAN });

          await openBoard(page);
          await memberTaskLink(page, OTHER_TITLE).click();
          await expect(page).toHaveURL(
            new RegExp(`/board/tasks/${second.taskId}$`, "u"),
          );
          await card
            .getByRole("button", { name: "Pick up in token-store" })
            .click();
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${second.taskId}$`, "u"),
          );
          await expect(taskRow(page, OTHER_TITLE)).toBeVisible();
          await worktreeIn(mine, second.taskId);
        },
        { env: fakeClaude() },
      );
    });
  });
});

test("on a real server, a member task I picked up lists their documents and none of mine, as on the Board, carries comments both ways, stays read only, names its creator, and keeps each task's tabs to itself", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", REVIEWED_PLAN);
      writeTaskDocument(shared.taskFolder, "notes.md", NOTES);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, shared.taskId, ["notes.md", "plan.md", "task.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          const mine = await createTask(me, page, MY_TITLE);
          writeTaskDocument(mine.taskFolder, "plan.md", MY_PLAN);
          await connectAs(me, page, server, OWNER);
          await showTaskView(page, MY_TITLE);
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${mine.taskId}$`, "u"),
          );
          await documentLink(taskView(page), "plan.md").click();
          await expectShownDocument(page, {
            name: "plan.md",
            heading: "My plan",
          });

          await openBoard(page);
          await memberTaskLink(page, TITLE).click();
          await expectDocuments(memberTask(page), [
            "task.md",
            "plan.md",
            "notes.md",
          ]);
          await pickUp(page, {
            repo: mine.repo,
            taskId: shared.taskId,
            title: TITLE,
          });
          await expectNoTabs(page);
          const worktree = await worktreeIn(mine.repo, shared.taskId);
          await expect
            .poll(() => copiesIn(worktree, shared.taskFolder))
            .toMatchObject({ "notes.md": NOTES, "plan.md": REVIEWED_PLAN });
          await expectDocuments(taskView(page), [
            "task.md",
            "plan.md",
            "notes.md",
          ]);
          await expect(creatorOf(taskRow(page, TITLE))).toBeVisible();
          await expect(creatorOf(taskView(page))).toBeVisible();

          await documentLink(taskView(page), "plan.md").click();
          await expectShownDocument(page, {
            name: "plan.md",
            heading: "The plan",
          });
          await expect(
            taskPanel(page).getByRole("img", {
              name: /^From .+'s session · Read only$/u,
            }),
          ).toBeVisible();
          await expect(
            taskPanel(page).getByRole("button", { name: "Add to artifacts" }),
          ).toHaveCount(0);

          await commentOnPassage(page, {
            name: "plan.md",
            from: "shard",
            to: "store",
            body: MY_BODY,
          });
          await threadsOn(server, shared.taskId, 1);
          expect(
            rowsOf(await server.dump(), "comment_thread")
              .filter(({ task_id }) => task_id === shared.taskId)
              .map(({ owner }) => owner),
          ).toEqual([memberOf(await server.dump(), OWNER.email)]);

          const samsPlan = await documentRowOf(
            server,
            shared.taskId,
            "plan.md",
          );
          await expect(
            server.pushAs(ownerToken, randomUUID(), [
              {
                id: 1,
                name: "document.save",
                args: {
                  id: samsPlan.id,
                  visibility: "organization",
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                  deletedAt: null,
                  taskId: shared.taskId,
                  path: samsPlan.path,
                  contentHash: hashOf(NOTES),
                  size: Buffer.byteLength(NOTES),
                },
              },
            ]),
          ).rejects.toThrow(/SYNC\.NOT_OWNER/u);
          await hashOnServer(server, shared.taskId, REVIEWED_PLAN);

          await comeToTheFront(samPage);
          await openSessionView(samPage, shared, TITLE);
          await taskDocumentRow(samPage, "plan.md").getByRole("link").click();
          await expect(tab(samPage, "plan.md")).toHaveAttribute(
            "aria-selected",
            "true",
          );
          const mineOnTheirs = taskPanel(samPage).getByRole("button", {
            name: "1 comment on this passage",
          });
          await expect(mineOnTheirs).toBeVisible();
          await mineOnTheirs.click();
          const myThread = commentThread(samPage, MY_QUOTE);
          await expect(myThread.getByText(MY_BODY)).toBeVisible();
          await expect(
            myThread.getByText("Marie", { exact: true }),
          ).toBeVisible();
          await commentOnPassage(samPage, {
            name: "plan.md",
            from: "its",
            to: "index",
            body: THEIR_BODY,
          });
          await threadsOn(server, shared.taskId, 2);

          await comeToTheFront(page);
          const counters = taskPanel(page).getByRole("button", {
            name: "1 comment on this passage",
          });
          await expect(counters).toHaveCount(2);
          await counters.nth(1).click();
          const theirThread = commentThread(page, THEIR_QUOTE);
          await expect(theirThread.getByText(THEIR_BODY)).toBeVisible();
          await expect(
            theirThread.getByText("Sam", { exact: true }),
          ).toBeVisible();

          await showTaskView(page, MY_TITLE);
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${mine.taskId}\\?`, "u"),
          );
          await expectShownDocument(page, {
            name: "plan.md",
            heading: "My plan",
          });
        },
        { env: fakeClaude() },
      );
    });
  });
});

test("on a real server, a session of a task I picked up lists their documents read only in its panel with no tab open, on the branch of my worktree, and opens one read only", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      writeTaskDocument(shared.taskFolder, "notes.md", NOTES);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, shared.taskId, ["notes.md", "plan.md", "task.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          const { repo } = await createTask(me, page, MY_TITLE);
          await connectAs(me, page, server, OWNER);

          await pickUp(page, { repo, taskId: shared.taskId, title: TITLE });
          await expectNoTabs(page);
          const worktree = await worktreeIn(repo, shared.taskId);
          await taskView(page)
            .getByRole("link", { name: "New session" })
            .click();
          await submitSession(page, SESSION_PROMPT);

          await expectNoTabs(page);
          await expect(
            taskDocumentList(page).getByRole("listitem"),
          ).toHaveCount(2);
          await expect(taskDocumentRow(page, "plan.md")).toHaveCount(1);
          await expect(taskDocumentRow(page, "notes.md")).toHaveCount(1);
          await expect(taskDocumentRow(page, "task.md")).toHaveCount(0);
          await expect(
            taskPanel(page).getByText(
              git(worktree, "branch", "--show-current"),
              {
                exact: true,
              },
            ),
          ).toBeVisible();
          await expect(
            taskPanel(page).getByRole("combobox", { name: "Search files" }),
          ).toBeVisible();

          await taskDocumentRow(page, "notes.md").getByRole("link").click();
          await expectShownDocument(page, {
            name: "notes.md",
            heading: "Notes",
          });
          await expect(
            taskPanel(page).getByRole("img", {
              name: /^From .+'s session · Read only$/u,
            }),
          ).toBeVisible();
          await expect(
            taskPanel(page).getByRole("button", { name: "Add to artifacts" }),
          ).toHaveCount(0);
        },
        { env: fakeClaude() },
      );
    });
  });
});

test("on a real server, a picked-up task turns off and on from its page and its menu, puts itself down, and picking it up again from the Board brings back the same task turned on, its session and fresh copies of their documents", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, shared.taskId, ["plan.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          const { repo } = await createTask(me, page, MY_TITLE);
          await connectAs(me, page, server, OWNER);

          await pickUp(page, { repo, taskId: shared.taskId, title: TITLE });
          const worktree = await worktreeIn(repo, shared.taskId);
          await expect
            .poll(() => copiesIn(worktree, shared.taskFolder))
            .toMatchObject({ "plan.md": PLAN });
          await documentLink(taskView(page), "plan.md").click();
          await expect(
            reader(page, "plan.md").getByText("We shard the store by key."),
          ).toBeVisible();
          const row = sidebarTaskRow(page, TITLE);
          await row.click({ button: "right" });
          await expect(rowMenu(page).getByRole("menuitem")).toHaveText([
            "Turn off",
            "Mark comments as read",
            "Put down",
          ]);
          await expect(menuItem(page, "Turn off")).toBeEnabled();
          await closeMenu(page);

          await turnButton(page, "Turn off").click();
          await expect(turnButton(page, "Turn on")).toBeVisible();
          await expect(taskView(page)).toContainText("OffTurn on");
          await expect(
            taskView(page).getByText("A new session turns the task back on.", {
              exact: true,
            }),
          ).toBeVisible();
          await row.click({ button: "right" });
          await expect(rowMenu(page).getByRole("menuitem")).toHaveText([
            "Turn on",
            "Mark comments as read",
            "Put down",
          ]);
          await menuItem(page, "Turn on").click();
          await expect(turnButton(page, "Turn off")).toBeVisible();

          await taskView(page)
            .getByRole("link", { name: "New session" })
            .click();
          const session = await submitSession(page, SESSION_PROMPT);
          expect(session.taskId).toBe(shared.taskId);
          await expectTerminalText(page, "fake claude");

          await sessionRow(page, SESSION_PROMPT).click({ button: "right" });
          await expect(markUnreadItem(page)).toBeVisible();
          await closeMenu(page);
          await row.click({ button: "right" });
          await expect(menuItem(page, "Turn off")).toBeEnabled();
          await menuItem(page, "Put down").click();

          await expect(page).toHaveURL(
            new RegExp(`/board/tasks/${shared.taskId}(?:\\?.*)?$`, "u"),
          );
          await expect(row).toHaveCount(0);
          await expect(sessionRow(page, /^Read their plan/u)).toHaveCount(0);
          await page.goBack();
          await expect(page).toHaveURL(
            new RegExp(`/board/tasks/${shared.taskId}(?:\\?.*)?$`, "u"),
          );
          await expect(
            memberTask(page).getByRole("region", {
              name: /^Pick up .+ task$/u,
            }),
          ).toBeVisible();

          await comeToTheFront(samPage);
          writeTaskDocument(shared.taskFolder, "plan.md", NEW_PLAN);
          await hashOnServer(server, shared.taskId, NEW_PLAN);

          await comeToTheFront(page);
          await pickUp(page, { repo, taskId: shared.taskId, title: TITLE });
          await expect(row).toBeVisible();
          await expect(sessionRow(page, /^Read their plan/u)).toHaveCount(1);
          await expect(turnButton(page, "Turn off")).toBeVisible();
          await row.click({ button: "right" });
          await expect(rowMenu(page).getByRole("menuitem")).toHaveText([
            "Turn off",
            "Mark comments as read",
            "Put down",
          ]);
          await closeMenu(page);
          expect(await worktreeIn(repo, shared.taskId)).toBe(worktree);
          await expect
            .poll(() => copiesIn(worktree, shared.taskFolder))
            .toMatchObject({ "plan.md": NEW_PLAN });
          await documentLink(taskView(page), "plan.md").click();
          await expect(
            reader(page, "plan.md").getByText("We shard the store by tenant."),
          ).toBeVisible();
          expect(
            modesIn(worktree, shared.taskFolder).every(
              (mode) => mode === READ_ONLY,
            ),
          ).toBe(true);
        },
        { env: fakeClaude() },
      );
    });
  });
});

test("on a real server, a picked-up task its member archives shows archived, keeps its session readable and offers no new one", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(test.info().outputPath("sam", "user-data"), async (sam) => {
      const samPage = await openApp(sam, "light");
      const shared = await createTask(sam, samPage, TITLE);
      writeTaskDocument(shared.taskFolder, "plan.md", PLAN);
      await connectAs(sam, samPage, server, MEMBER);
      await sharedOf(server, shared.taskId, ["plan.md"]);

      await withApp(
        test.info().outputPath("me", "user-data"),
        async (me) => {
          const page = await openApp(me, "light");
          const { repo } = await createTask(me, page, MY_TITLE);
          await connectAs(me, page, server, OWNER);

          await pickUp(page, { repo, taskId: shared.taskId, title: TITLE });
          await worktreeIn(repo, shared.taskId);
          await taskView(page)
            .getByRole("link", { name: "New session" })
            .click();
          await submitSession(page, SESSION_PROMPT);
          await expectTerminalText(page, "fake claude");

          await comeToTheFront(samPage);
          await sidebarTaskRow(samPage, TITLE).click({ button: "right" });
          await menuItem(samPage, "Archive").click();
          await samPage
            .getByRole("dialog", { name: `Archive task “${TITLE}”?` })
            .getByRole("button", { name: /^Archive/u })
            .click();
          await expect(sidebarTaskRow(samPage, TITLE)).toHaveCount(0);

          await comeToTheFront(page);
          const row = taskRow(page, `${TITLE}, archived`);
          await expect(row).toBeVisible({ timeout: 30_000 });
          await expect(
            row.getByText("archived", { exact: true }),
          ).toBeVisible();
          await row.click();
          await expect(page).toHaveURL(
            new RegExp(`/tasks/${shared.taskId}/sessions/[^/]+$`, "u"),
          );
          await page
            .getByTitle(`Open the task: ${TITLE}`, { exact: true })
            .click();
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${shared.taskId}$`, "u"),
          );
          await expect(
            taskView(page).getByText(/archived this task\./u),
          ).toBeVisible();
          await expect(
            taskView(page).getByRole("link", { name: "New session" }),
          ).toHaveCount(0);
          await expect(
            taskView(page).getByRole("button", { name: "New session" }),
          ).toHaveCount(0);
          await expect(sessionRow(page, /^Read their plan/u)).toHaveCount(1);

          await expectNoNewSessionIn(me, page);

          await sessionRow(page, /^Read their plan/u).click();
          await expect(page).toHaveURL(
            new RegExp(`/tasks/${shared.taskId}/sessions/[^/]+$`, "u"),
          );
          await expect(
            sessionOffBar(page, /archived this task\./u),
          ).toBeVisible();
          await expect(resumeButton(page)).toHaveCount(0);
          await expectNoNewSessionIn(me, page);

          await page.goto(`${APP_URL}tasks/${shared.taskId}/new-session`);
          await expect(page).toHaveURL(
            new RegExp(`app/tasks/${shared.taskId}$`, "u"),
          );
          await expect(
            taskView(page).getByText(/archived this task\./u),
          ).toBeVisible();
        },
        { env: fakeClaude() },
      );
    });
  });
});
