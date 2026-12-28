import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";
import type { Board, FileRead, MemberTaskView } from "@repo/sdk";
import { build } from "tsdown";

import type {
  HostClientProbe,
  ProbedCommentThread,
  ProbeOutcome,
} from "./host-client-probe.page.js";

const entry = fileURLToPath(
  new URL("host-client-probe.page.ts", import.meta.url),
);

declare global {
  var hostClientProbe: HostClientProbe;
}

export async function installHostClientProbe(
  page: Page,
  outDir: string,
): Promise<void> {
  await build({
    config: false,
    entry: { probe: entry },
    outDir,
    format: "iife",
    platform: "browser",
    target: "chrome130",
    dts: false,
    logLevel: "silent",
    deps: { alwaysBundle: [/.*/] },
    inputOptions: {
      resolve: { conditionNames: ["source", "import", "browser", "default"] },
    },
  });
  await page.evaluate(readFileSync(join(outDir, "probe.iife.js"), "utf8"));
}

export function probedHostPid(page: Page): Promise<number> {
  return page.evaluate(() => globalThis.hostClientProbe.hostPid());
}

export function probedHostVersion(page: Page): Promise<string> {
  return page.evaluate(() => globalThis.hostClientProbe.hostVersion());
}

export function probedReconnects(page: Page): Promise<number> {
  return page.evaluate(() => globalThis.hostClientProbe.reconnects());
}

export function callOnceThePortCloses(
  page: Page,
  waitMs: number,
): Promise<ProbeOutcome> {
  return page.evaluate(
    (wait) => globalThis.hostClientProbe.callOnceThePortCloses(wait),
    waitMs,
  );
}

export function keepFastMode(page: Page): Promise<void> {
  return page.evaluate(() => globalThis.hostClientProbe.keepFastMode());
}

export function probedDocumentPath(
  page: Page,
  taskId: string,
  name: string,
): Promise<string> {
  return page.evaluate(
    ([task, file]) => globalThis.hostClientProbe.documentPath(task, file),
    [taskId, name] as const,
  );
}

export function createCommentThread(
  page: Page,
  { taskId, path, body }: { taskId: string; path: string; body: string },
): Promise<string> {
  return page.evaluate(
    ([task, file, text]) =>
      globalThis.hostClientProbe.createCommentThread(task, file, text),
    [taskId, path, body] as const,
  );
}

export function createCommentThreads(
  page: Page,
  { taskId, path, quotes }: { taskId: string; path: string; quotes: string[] },
): Promise<number> {
  return page.evaluate(
    ([task, file, all]) =>
      globalThis.hostClientProbe.createCommentThreads(task, file, all),
    [taskId, path, quotes] as const,
  );
}

export function replyToCommentThread(
  page: Page,
  threadId: string,
  body: string,
): Promise<string> {
  return page.evaluate(
    ([thread, text]) =>
      globalThis.hostClientProbe.replyToCommentThread(thread, text),
    [threadId, body] as const,
  );
}

export function resolveCommentThread(
  page: Page,
  threadId: string,
): Promise<void> {
  return page.evaluate(
    (thread) => globalThis.hostClientProbe.resolveCommentThread(thread),
    threadId,
  );
}

export function probedCommentThreads(
  page: Page,
  taskId: string,
  path: string,
): Promise<ProbedCommentThread[]> {
  return page.evaluate(
    ([task, file]) => globalThis.hostClientProbe.commentThreads(task, file),
    [taskId, path] as const,
  );
}

export function checkServer(page: Page): Promise<void> {
  return page.evaluate(() => globalThis.hostClientProbe.checkServer());
}

export function probedTeamBoard(page: Page): Promise<Board> {
  return page.evaluate(() => globalThis.hostClientProbe.teamBoard());
}

export function probedTeamTask(
  page: Page,
  taskId: string,
): Promise<MemberTaskView> {
  return page.evaluate(
    (task) => globalThis.hostClientProbe.teamTask(task),
    taskId,
  );
}

export function probedTeamDocument(
  page: Page,
  { taskId, path }: { taskId: string; path: string },
): Promise<FileRead> {
  return page.evaluate(
    (input) =>
      globalThis.hostClientProbe.teamDocument(input.taskId, input.path),
    { taskId, path },
  );
}

export function watchTeamBoard(page: Page): Promise<void> {
  return page.evaluate(() => globalThis.hostClientProbe.watchTeamBoard());
}

export function teamCardsSeen(page: Page): Promise<number> {
  return page.evaluate(() => globalThis.hostClientProbe.teamCardsSeen());
}
