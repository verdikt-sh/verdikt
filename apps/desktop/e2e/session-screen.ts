import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState } from "./fake-claude.js";
import { homeOf } from "./script-tasks.js";

export type ClaudeStart = { args: string[]; cwd: string };

export function sessionTerminal(page: Page): Locator {
  return page.getByRole("main", { name: "Session" });
}

export function sessionOffBar(page: Page, text: RegExp): Locator {
  return page.getByRole("status").filter({ hasText: text });
}

export function resumeButton(page: Page): Locator {
  return page.getByRole("button", { name: "Resume", exact: true });
}

export function sessionFailedBar(page: Page): Locator {
  return page
    .getByRole("alert")
    .filter({ hasText: /Claude Code stopped with an error/u });
}

export function retryButton(page: Page): Locator {
  return page.getByRole("button", { name: "Retry", exact: true });
}

export function sessionRow(
  page: Page,
  title: string | RegExp,
  level = 2,
): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level, name: title });
}

export async function openSessionView(
  page: Page,
  { taskId, sessionId }: { taskId: string; sessionId: string },
  title: string | RegExp,
): Promise<void> {
  await sessionRow(page, title).click();
  await expect(page).toHaveURL(
    new RegExp(`/tasks/${taskId}/sessions/${sessionId}$`, "u"),
  );
  await expect(
    sessionTerminal(page).locator(".xterm-helper-textarea"),
  ).toBeFocused();
}

export function claudeStarts(): ClaudeStart[] {
  return reportedArgv(fakeClaudeState()).map(({ args, cwd }) => ({
    args,
    cwd,
  }));
}

export async function nextClaudeStart(seen: number): Promise<ClaudeStart> {
  await expect.poll(() => claudeStarts().length).toBeGreaterThan(seen);
  const start = claudeStarts()[seen];
  if (start === undefined) {
    throw new Error("the fake claude reported no start");
  }
  return start;
}

export async function worktreeOf(
  app: ElectronApplication,
  slug: string,
): Promise<string> {
  return `${await homeOf(app)}/Verdikt/worktrees/platform/${slug}`;
}

export function argumentAfter(args: readonly string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? "";
}
