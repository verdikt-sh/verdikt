import { appendFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { storagePoliciesSchema } from "@repo/server-contract/storage.contract";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { focusSession } from "./comments-screen.js";
import { conversationFilesOf } from "./conversation-files.js";
import {
  cleanCreatedTasks,
  type CreatedTask,
  createTask,
} from "./created-task.js";
import { type TestHome, withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  disconnectButton,
  openApp,
  openOrganization,
  organizationCard,
  reopenApp,
} from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  openSessionView,
} from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { shots } from "./shots.js";
import { leaveSettings, OWNER, syncStatus } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Throttle the tokens";
const SAID = "We throttle every token by key.";
const DAY_MS = 86_400_000;
const SETTINGS = "verdikt-app://app/settings";
const KEEPS_A_CONVERSATION = { FAKE_AGENT_CONVERSATION: "keep" };

type Files = ReturnType<typeof conversationFilesOf>;

type Move = { state: string; reason: string | null };

type Talk = { created: CreatedTask; files: Files };

type Staying = {
  talk: Talk;
  device: Device;
  reason: string;
  words: string;
};

type Device = { userData: string; home: TestHome };

const homes: string[] = [];

useRealPostgres();

test.setTimeout(600_000);

test.afterEach(() => {
  cleanCreatedTasks();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function newDevice(): Device {
  const home = prepareTestHome();
  homes.push(home.home);
  return { userData: test.info().outputPath("user-data"), home };
}

function on<T>(
  { userData, home }: Device,
  use: (app: ElectronApplication) => Promise<T>,
): Promise<T> {
  return withApp(userData, use, { home, env: KEEPS_A_CONVERSATION });
}

function databaseOf({ userData }: Device): DatabaseSync {
  return new DatabaseSync(join(userData, "app.db"));
}

function moveOf(device: Device, sessionId: string): Move | null {
  const database = databaseOf(device);
  try {
    const row = database
      .prepare("SELECT state, reason FROM storage_move WHERE item_id = ?")
      .get(sessionId);
    return row === undefined
      ? null
      : {
          state: String(row.state),
          reason: row.reason === null ? null : String(row.reason),
        };
  } finally {
    database.close();
  }
}

function leavesInFuture(device: Device, sessionId: string): boolean {
  const database = databaseOf(device);
  try {
    const row = database
      .prepare("SELECT leaves_at FROM storage_move WHERE item_id = ?")
      .get(sessionId);
    return (
      typeof row?.leaves_at === "string" &&
      new Date(row.leaves_at).getTime() > Date.now()
    );
  } finally {
    database.close();
  }
}

function letSevenDaysPass(device: Device, sessionId: string): void {
  const database = databaseOf(device);
  try {
    database
      .prepare("UPDATE storage_move SET leaves_at = ? WHERE item_id = ?")
      .run(new Date(Date.now() - DAY_MS).toISOString(), sessionId);
  } finally {
    database.close();
  }
}

async function connected(
  app: ElectronApplication,
  server: RealServer,
): Promise<Page> {
  await server.createOwner(OWNER);
  const page = await openApp(app, "light");
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(organizationCard(page)).toBeVisible();
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
  return page;
}

async function talked(
  app: ElectronApplication,
  page: Page,
  device: Device,
): Promise<Talk> {
  const created = await createTask(app, page, TITLE);
  await openSessionView(page, created, TITLE);
  await expectTerminalText(page, "fake claude");
  const files = conversationFilesOf({
    home: device.home.home,
    worktree: created.worktree,
    userData: device.userData,
    sessionId: created.sessionId,
    conversationId: argumentAfter(
      (await nextClaudeStart(0)).args,
      "--session-id",
    ),
  });
  await expect.poll(() => existsSync(files.file)).toBe(true);
  appendFileSync(
    files.file,
    `${JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: SAID }] } })}\n`,
  );
  await comeBackToTheApp(page);
  await focusSession(page);
  await typeHook(page, "UserPromptSubmit");
  await typeHook(page, "Stop", { last_assistant_message: SAID });
  await expect.poll(() => existsSync(files.copies)).toBe(true);
  return { created, files };
}

async function archive(page: Page, { worktree }: CreatedTask): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: TITLE, exact: true })
    .click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog", { name: `Archive task “${TITLE}”?` })
    .getByRole("button", { name: /^Archive/u })
    .click();
  await expect
    .poll(() => existsSync(worktree), { timeout: 60_000 })
    .toBe(false);
}

async function moveOnceArchived(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await page.goto(`${SETTINGS}/storage`);
  await page.getByRole("combobox", { name: "Keep Conversations" }).click();
  await page.getByRole("option", { name: "Move once archived" }).click();
  const question = page.getByRole("dialog", {
    name: "Move conversations to the server?",
  });
  await expect(question).not.toContainText("Secrets stay hidden");
  await shots(app, page, "move-question");
  await question.getByRole("button", { name: /^Move/u }).click();
  await expect(question).toHaveCount(0);
}

function archivedTask(page: Page): Locator {
  return page.getByRole("main", { name: "Archived task" });
}

async function readyToMove(
  app: ElectronApplication,
  { server, device }: { server: RealServer; device: Device },
): Promise<Talk> {
  const page = await connected(app, server);
  const talk = await talked(app, page, device);
  await archive(page, talk.created);
  await moveOnceArchived(app, page);
  await page
    .getByRole("switch", { name: "Also remove the agent's own file" })
    .click();
  await expectMove(device, talk, { state: "waiting", reason: null });
  expect(existsSync(talk.files.copies)).toBe(true);
  expect(existsSync(talk.files.file)).toBe(true);
  return talk;
}

async function expectMove(
  device: Device,
  { created }: Talk,
  move: Move | null,
): Promise<void> {
  await expect
    .poll(() => moveOf(device, created.sessionId), { timeout: 170_000 })
    .toEqual(move);
}

async function expectFiles(
  { files }: Talk,
  where: "here" | "gone",
): Promise<void> {
  for (const path of [files.copies, files.file]) {
    await expect.poll(() => existsSync(path)).toBe(where === "here");
  }
}

async function askToDisconnect(
  app: ElectronApplication,
  page: Page,
): Promise<Locator> {
  await openOrganization(app, page);
  await disconnectButton(page).click();
  return page.getByRole("dialog", { name: "Disconnect from Northwind?" });
}

test("a conversation of an archived task leaves this device once the server is proven to hold it, comes back when it is opened, and goes on", async () => {
  const device = newDevice();
  await withRealServer(async (server) => {
    const talk = await on(device, (app) =>
      readyToMove(app, { server, device }),
    );
    const { taskId, sessionId } = talk.created;
    letSevenDaysPass(device, sessionId);

    await on(device, async (app) => {
      const page = await reopenApp(app);
      await expectMove(device, talk, { state: "moved", reason: null });
      await expectFiles(talk, "gone");

      await page.goto(
        `${SETTINGS}/storage/browse?kind=conversations&where=server`,
      );
      await expect(page.getByText(TITLE).first()).toBeVisible();
      await shots(app, page, "only-on-server");

      await page.goto(`verdikt-app://app/archived/tasks/${taskId}`);
      const release = await server.holdConversationChunks();
      await archivedTask(page)
        .getByRole("region", { name: "Sessions" })
        .getByRole("link", { name: TITLE })
        .click();
      await expect(page.getByText("Downloading from Northwind")).toBeVisible();
      await shots(app, page, "coming-back");
      await release();
      await expect(
        page.getByRole("log", { name: "Conversation" }),
      ).toContainText(SAID);
      await expectFiles(talk, "here");

      const before = claudeStarts().length;
      await page.getByRole("button", { name: "Restore" }).click();
      const { args } = await nextClaudeStart(before);
      expect(argumentAfter(args, "--resume")).not.toBe("");
    });
  });
});

test("leaving the organization first offers back the conversation only its server has, and says it when the server is out of reach", async () => {
  const device = newDevice();
  await withRealServer(async (server) => {
    const talk = await on(device, (app) =>
      readyToMove(app, { server, device }),
    );
    letSevenDaysPass(device, talk.created.sessionId);

    await on(device, async (app) => {
      const page = await reopenApp(app);
      await expectMove(device, talk, { state: "moved", reason: null });
      await expectFiles(talk, "gone");

      const question = await askToDisconnect(app, page);
      await expect(question).toContainText(
        "kept only on the server of Northwind",
      );
      await shots(app, page, "leaving-question");
      await question.getByRole("button", { name: "Bring back first" }).click();
      await expect(question).not.toContainText(
        "kept only on the server of Northwind",
      );
      await expectFiles(talk, "here");
      await question.getByRole("button", { name: /^Disconnect/u }).click();
      await expect(question).toHaveCount(0);
      await expectFiles(talk, "here");
      await expectMove(device, talk, null);
    });
  });
});

function signedOutBanner(page: Page): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: "only on the server of Northwind" });
}

test("a session the server ended while the app was closed is said at once, with what it leaves out of reach, until the member signs in to that organization again", async () => {
  const device = newDevice();
  await withRealServer(async (server) => {
    const talk = await on(device, (app) =>
      readyToMove(app, { server, device }),
    );
    letSevenDaysPass(device, talk.created.sessionId);
    await on(device, async () => {
      await expectMove(device, talk, { state: "moved", reason: null });
      await expectFiles(talk, "gone");
    });
    await server.endSessionsOf(OWNER.email);

    await on(device, async (app) => {
      const page = await reopenApp(app);
      const banner = signedOutBanner(page);
      await expect(banner).toBeVisible();
      await expect(banner).toContainText("1 item is only on the server");
      await shots(app, page, "signed-out-banner");

      await banner.getByRole("link", { name: "Sign in" }).click();
      await expect(
        page.getByRole("heading", { name: "Sign in to Northwind" }),
      ).toBeVisible();
      await expect(page.getByLabel("Server")).toHaveValue(server.origin);
      await shots(app, page, "sign-in-again");
      await connectTo(page, server, OWNER);

      await expect(banner).toHaveCount(0);
      await expect(syncStatus(page)).toHaveText("Synced");
      await expect(banner).toHaveCount(0);

      await page.goto("verdikt-app://app/settings/storage");
      const scope = page.getByRole("radio", { name: "Northwind" });
      await expect(scope).toBeVisible();
      await server.endSessionsOf(OWNER.email);
      await expect(banner).toContainText("1 item is only on the server", {
        timeout: 60_000,
      });
      await expect(scope).toBeVisible();
      await expect(page.getByText("Unknown organization")).toHaveCount(0);
      await shots(app, page, "signed-out-on-storage");
    });
  });
});

test("a conversation stays here when, on the day it should leave, its server dropped a part of it or is out of reach", async () => {
  const device = newDevice();
  await withRealServer(async (server) => {
    const talk = await on(device, (app) =>
      readyToMove(app, { server, device }),
    );
    const { sessionId } = talk.created;
    letSevenDaysPass(device, sessionId);
    await server.pruneConversations();

    await on(device, async (app) => {
      await reopenApp(app);
      await expect
        .poll(() => leavesInFuture(device, sessionId), { timeout: 170_000 })
        .toBe(true);
      await expectFiles(talk, "here");
    });
    letSevenDaysPass(device, sessionId);
    await server.stop();

    await on(device, async (app) => {
      const page = await reopenApp(app);
      await expectMove(device, talk, {
        state: "waiting",
        reason: "unreachable",
      });
      await expectFiles(talk, "here");
      await page.goto(`${SETTINGS}/storage/browse?kind=conversations`);
      await expect(page.getByText(TITLE).first()).toBeVisible();
      await shots(app, page, "stays-here");
    });
  });
});

async function setConversationsPolicy(
  { server, token }: { server: RealServer; token: string },
  changes: { keep?: boolean; maxAgeDays?: number | null },
): Promise<void> {
  const response = await fetch(`${server.origin}/api/v1/storage/policies`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const { kinds } = storagePoliciesSchema.parse(await response.json());
  const known = kinds.find(({ kind }) => kind === "conversations");
  await server.setRuleAs(token, {
    path: "storage/policy",
    rule: {
      kind: "conversations",
      keep: true,
      maxBytes: null,
      maxAgeDays: null,
      afterArchiveDays: null,
      whenFull: "stop",
      confirmed: true,
      revision: known?.policy.revision ?? 0,
      ...changes,
    },
  });
}

async function chooseToSend(
  page: Page,
  choice: "Do not send" | "Send",
): Promise<void> {
  await page.goto(`${SETTINGS}/storage`);
  await page.getByRole("radio", { name: "Northwind", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Conversations", exact: true })
    .click();
  await page.getByRole("option", { name: choice, exact: true }).click();
}

async function expectStays(
  app: ElectronApplication,
  page: Page,
  { talk, device, reason, words }: Staying,
): Promise<void> {
  await expect(async () => {
    await page.goto(`${SETTINGS}/storage`);
    await page
      .getByRole("switch", { name: "Also remove the agent's own file" })
      .click();
    await expect
      .poll(() => moveOf(device, talk.created.sessionId), { timeout: 5000 })
      .toEqual({ state: "staying", reason });
  }).toPass({ timeout: 90_000 });
  await expectFiles(talk, "here");
  await page.getByRole("button", { name: /^See why .* here$/u }).click();
  const why = page.getByRole("dialog", { name: /^Why they stay on/u });
  await expect(why).toContainText(words);
  await expect(why).toContainText(TITLE);
  await shots(app, page, `stays-${reason}`);
  await why.getByRole("button", { name: "Close" }).click();
  await expect(why).toHaveCount(0);
}

test("a conversation that waits to leave stays, and says why, once it is no longer sent, or its server would delete it or no longer keeps it", async () => {
  const device = newDevice();
  await withRealServer(async (server) => {
    await on(device, async (app) => {
      const talk = await readyToMove(app, { server, device });
      const page = await app.firstWindow();

      const token = await server.signIn(OWNER);
      await server.setRuleAs(token, {
        path: "sending/rules",
        rule: { kind: "conversations", rule: "choice", revision: 0 },
      });
      await chooseToSend(page, "Do not send");
      await expectStays(app, page, {
        talk,
        device,
        reason: "sending-off",
        words: "Sending is off for this organization",
      });

      await chooseToSend(page, "Send");
      await setConversationsPolicy({ server, token }, { maxAgeDays: 3 });
      await expectStays(app, page, {
        talk,
        device,
        reason: "about-to-be-deleted",
        words: "The server is about to delete it",
      });

      await setConversationsPolicy({ server, token }, { keep: false });
      await expectStays(app, page, {
        talk,
        device,
        reason: "not-kept-by-server",
        words: "The server does not keep it",
      });
    });
  });
});
