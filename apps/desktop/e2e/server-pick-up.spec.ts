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
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pickFolderWith,
} from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { comeToTheFront, openApp, openOrganization } from "./server-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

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

function lockedFolderOf(worktree: string): string {
  return join(worktree, ".verdikt", "tasks", basename(worktree));
}

function copiesIn(worktree: string): Record<string, string> {
  const root = lockedFolderOf(worktree);
  const copies: Record<string, string> = {};
  for (const path of filesUnder(root)) {
    if (path === ".gitignore") continue;
    const name = path.split("/").at(-1) ?? path;
    copies[name] = readFileSync(join(root, path), "utf8");
  }
  return copies;
}

function modesIn(worktree: string): number[] {
  const root = lockedFolderOf(worktree);
  return filesUnder(root)
    .filter((path) => path !== ".gitignore")
    .map((path) => statSync(join(root, path)).mode & 0o777);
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
  await taskRow(page, TITLE).click();
  await expect(
    page.getByRole("region", { name: /^Pick up .+ task$/u }),
  ).toHaveCount(0);
  await expect(page.getByText("Picked up", { exact: true })).toHaveCount(0);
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
            new RegExp(`/tasks/${shared.taskId}$`, "u"),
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
            .poll(() => copiesIn(worktree))
            .toMatchObject({ "notes.md": NOTES, "plan.md": PLAN });
          expect(modesIn(worktree).every((mode) => mode === READ_ONLY)).toBe(
            true,
          );

          await comeToTheFront(samPage);
          writeTaskDocument(shared.taskFolder, "plan.md", NEW_PLAN);
          rmSync(join(shared.taskFolder, "notes.md"));
          await sharedOf(server, shared.taskId, ["plan.md"]);

          await expect
            .poll(() => copiesIn(worktree), { timeout: 30_000 })
            .toMatchObject({ "plan.md": NEW_PLAN });
          expect(copiesIn(worktree)).not.toHaveProperty("notes.md");
          expect(modesIn(worktree).every((mode) => mode === READ_ONLY)).toBe(
            true,
          );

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
            new RegExp(`/tasks/${first.taskId}$`, "u"),
          );
          await expect(taskRow(page, TITLE)).toBeVisible();
          const worktree = await worktreeIn(mine, first.taskId);
          await expect
            .poll(() => copiesIn(worktree))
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
            new RegExp(`/tasks/${second.taskId}$`, "u"),
          );
          await expect(taskRow(page, OTHER_TITLE)).toBeVisible();
          await worktreeIn(mine, second.taskId);
        },
        { env: fakeClaude() },
      );
    });
  });
});
