import { basename } from "node:path";

import { expect, type Locator, type Page } from "@playwright/test";

import { board, memberTask, openBoard } from "./board-screen.js";
import { submitSession } from "./new-task-screen.js";

interface MemberSession {
  taskId: string;
  title: string;
  prompt: string;
  repo: string | null;
}

export function memberTaskLink(page: Page, title: string): Locator {
  return board(page).getByRole("link").filter({ hasText: title });
}

export function newStandaloneSession(scope: Locator): Locator {
  return scope.getByRole("link", { name: "New standalone session" });
}

export function chooseRepository(page: Page): Locator {
  return page.getByRole("button", { name: /Choose a repository$/u });
}

export async function openMemberTask(
  page: Page,
  { taskId, title }: Pick<MemberSession, "taskId" | "title">,
): Promise<void> {
  await openBoard(page);
  await memberTaskLink(page, title).click();
  await expect(page).toHaveURL(
    new RegExp(`/board/tasks/${taskId}(?:\\?.*)?$`, "u"),
  );
}

export async function launchOnMemberTask(
  page: Page,
  { taskId, title, prompt, repo }: MemberSession,
): Promise<void> {
  await openMemberTask(page, { taskId, title });
  await newStandaloneSession(memberTask(page)).click();
  await expect(page).toHaveURL(
    new RegExp(`/tasks/${taskId}/new-session(?:\\?.*)?$`, "u"),
  );
  if (repo !== null) {
    await chooseRepository(page).click();
    await page
      .getByRole("menuitemradio", { name: basename(repo), exact: true })
      .click();
  }
  const launched = await submitSession(page, prompt);
  expect(launched.taskId).toBe(taskId);
}
