import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { focusSession } from "./comments-screen.js";
import { conversationFilesOf } from "./conversation-files.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  type ServerRow,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { homeOf } from "./script-tasks.js";
import {
  comeToTheFront,
  openApp,
  openOrganization,
  reopenApp,
} from "./server-screen.js";
import {
  argumentAfter,
  nextClaudeStart,
  openSessionView,
} from "./session-screen.js";
import { typeHook } from "./session-status-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Throttle the tokens";
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const CHUNKS_PATH = "/api/v1/conversations/chunks";
const TURNED_OFF = { env: { VERDIKT_CONVERSATIONS_MAX_GB: "0" } };
const COPIES_A_LOT = 240_000;
const PULL_PATH = "/api/v1/sync/pull";
const COMPATIBILITY_PATH = "/api/v1/compatibility";
const LINE = `${JSON.stringify({ type: "assistant", message: "x".repeat(1000) })}\n`;
const MORE_THAN_A_CHUNK = 1500;

type Session = { conversation: string; manifest: string };

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function connectIn(
  app: ElectronApplication,
  { page, server }: { page: Page; server: RealServer },
): Promise<void> {
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(page.getByLabel("Organization", { exact: true })).toBeVisible();
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
}

function serverBanner(page: Page, server: RealServer): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: `Can't reach ${new URL(server.origin).host}.` });
}

async function startSession(
  app: ElectronApplication,
  { page, userData }: { page: Page; userData: string },
): Promise<Session> {
  const created = await createTask(app, page, TITLE);
  await openSessionView(page, created, TITLE);
  await expectTerminalText(page, "fake claude");
  const files = conversationFilesOf({
    home: await homeOf(app),
    worktree: created.worktree,
    userData,
    sessionId: created.sessionId,
    conversationId: argumentAfter(
      (await nextClaudeStart(0)).args,
      "--session-id",
    ),
  });
  await expect.poll(() => existsSync(files.file)).toBe(true);
  await focusSession(page);
  return { conversation: files.file, manifest: files.manifest };
}

async function endSession(page: Page): Promise<void> {
  await focusSession(page);
  await page.keyboard.type("fail-later 0");
  await page.keyboard.press("Enter");
}

async function copiesOf(server: RealServer): Promise<string[]> {
  return (await server.conversationCopies()).map((copy) => String(copy.id));
}

async function checkedAgain(
  page: Page,
  { server, mark }: { server: RealServer; mark: number },
): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await expect
    .poll(() => server.requestsSince(mark, COMPATIBILITY_PATH))
    .toBeGreaterThan(0);
  await expect
    .poll(() => server.requestsSince(mark, PULL_PATH))
    .toBeGreaterThan(0);
}

async function featuresOf(server: RealServer): Promise<string[]> {
  const response = await fetch(`${server.origin}${COMPATIBILITY_PATH}`);
  const { features } = (await response.json()) as { features: string[] };
  return features;
}

function chunksOf(
  rows: readonly ServerRow[],
): { seq: number; start: number }[] {
  return rows
    .map((row) => ({ seq: Number(row.seq), start: Number(row.start) }))
    .toSorted((a, b) => a.seq - b.seq);
}

test("the conversation of a session run right after connecting reaches the server as one copy equal to its file, goes on without a duplicate once Retry finds the server back, and is not sent again at the next launch", async () => {
  test.setTimeout(COPIES_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");

    const conversationBytes = await withApp(
      userData,
      async (app) => {
        const page = await openApp(app, "light");
        await connectIn(app, { page, server });
        const session = await startSession(app, { page, userData });

        await typeHook(page, "Stop");
        await expect.poll(() => copiesOf(server)).toHaveLength(1);
        const [copy = ""] = await copiesOf(server);
        await expect
          .poll(() =>
            server.copyContent(copy).equals(readFileSync(session.conversation)),
          )
          .toBe(true);

        await server.stop();
        appendFileSync(session.conversation, LINE.repeat(MORE_THAN_A_CHUNK));
        const keptAt = statSync(session.manifest).mtimeMs;
        await endSession(page);
        await expect
          .poll(() => statSync(session.manifest).mtimeMs)
          .not.toBe(keptAt);
        await comeToTheFront(page);
        const banner = serverBanner(page, server);
        await expect(banner).toBeVisible();
        await server.restart();
        await banner.getByRole("button", { name: "Retry" }).click();
        await expect(banner).toHaveCount(0);

        await expect
          .poll(() =>
            server.copyContent(copy).equals(readFileSync(session.conversation)),
          )
          .toBe(true);
        expect(await copiesOf(server)).toEqual([copy]);
        return readFileSync(session.conversation).length;
      },
      KEEPS_A_CONVERSATION,
    );

    const dump = await server.dump();
    const chunks = chunksOf(rowsOf(dump, "conversation_chunk"));
    expect(chunks.map(({ seq }) => seq)).toEqual(chunks.map((_, at) => at));
    expect(chunks.length).toBeGreaterThan(2);
    const [copy] = rowsOf(dump, "conversation_copy");
    expect(copy).toMatchObject({
      chunks: chunks.length,
      raw_bytes: conversationBytes,
    });

    await withApp(userData, async (app) => {
      const mark = server.mark();
      const page = await reopenApp(app);
      await expect(syncStatus(page)).toHaveText("Synced");
      await checkedAgain(page, { server, mark });
      expect(server.requestsSince(mark, CHUNKS_PATH)).toBe(0);
    });
    expect(chunksOf(rowsOf(await server.dump(), "conversation_chunk"))).toEqual(
      chunks,
    );
  });
});

test("a server whose operator turned the copy of conversations off is never sent a chunk", async () => {
  test.setTimeout(COPIES_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    expect(await featuresOf(server)).not.toContain("conversations");
    const userData = test.info().outputPath("user-data");

    await withApp(
      userData,
      async (app) => {
        const page = await openApp(app, "light");
        await connectIn(app, { page, server });
        const session = await startSession(app, { page, userData });
        const mark = server.mark();
        await typeHook(page, "Stop");
        await expect.poll(() => existsSync(session.manifest)).toBe(true);
        await checkedAgain(page, { server, mark });
        expect(server.requestsSince(mark, CHUNKS_PATH)).toBe(0);
      },
      KEEPS_A_CONVERSATION,
    );

    expect(server.logs()).not.toContain(CHUNKS_PATH);
    expect(await copiesOf(server)).toEqual([]);
    expect(
      server.blobs().filter((key) => key.startsWith("conversations/")),
    ).toEqual([]);
  }, TURNED_OFF);
});
