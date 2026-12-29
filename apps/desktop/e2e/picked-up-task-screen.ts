import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

import { worktreeOnceAdded } from "./created-task.js";
import { launchOnMemberTask } from "./member-task-screen.js";
import {
  commentComposer,
  reader,
  selectionBubble,
  selectPassage,
} from "./reader-screen.js";
import { connectTo, type RealServer } from "./real-server.js";
import { openOrganization } from "./server-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { leaveSettings, rowsOf, syncStatus } from "./sync-screen.js";

const TEMPORARY_COPY_SUFFIX = ".writing";

export async function connectAs(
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

export async function sharedOf(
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

export function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.endsWith(TEMPORARY_COPY_SUFFIX))
    .filter((path) => statSync(join(folder, path)).isFile())
    .toSorted(byName);
}

export function lockedFolderOf(worktree: string, taskFolder: string): string {
  return join(worktree, ".verdikt", "tasks", basename(taskFolder));
}

export function copiesIn(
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

export async function worktreeIn(
  repo: string,
  taskId: string,
): Promise<string> {
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(repo, taskId);
      return worktree;
    })
    .not.toBe("");
  return worktree;
}

export function taskView(page: Page): Locator {
  return page.getByRole("main", { name: "Task", exact: true });
}

export function documentLink(scope: Locator, name: string): Locator {
  return scope
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ has: scope.page().getByText(name, { exact: true }) })
    .getByRole("link");
}

export async function pickUp(
  page: Page,
  {
    repo,
    taskId,
    title,
    prompt,
  }: { repo: string | null; taskId: string; title: string; prompt: string },
): Promise<void> {
  await launchOnMemberTask(page, {
    repo,
    taskId,
    title,
    prompt,
  });
  await showTaskView(page, title);
  await expect(page).toHaveURL(
    new RegExp(`app/tasks/${taskId}(?:\\?.*)?$`, "u"),
  );
}

export async function commentOnPassage(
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

export async function threadsOn(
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
