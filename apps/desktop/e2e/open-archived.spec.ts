import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { conversationFilesOf } from "./conversation-files.js";
import {
  cleanCreatedTasks,
  createTask,
  worktreeOnceAdded,
} from "./created-task.js";
import { type TestHome, withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import {
  addGitRepository,
  openNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import {
  openApp,
  openOrganization,
  organizationCard,
} from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  openSessionView,
  sessionRow,
  sessionTerminal,
} from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { resize, shots } from "./shots.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const MANY = mockupTasks(300);
const WINDOW = { width: 1280, height: 820 };
const PHONE = { width: 360, height: 820 };
const REPORT = "# Client report\n\nTwelve accounts grew this week.\n";
const REPLY =
  "Twelve accounts grew. I wrote report.md.\n\n<verdikt-step-done/>";
const LOST_TITLE = "Write the weekly report";
const CONTENT_PATH = "/api/v1/conversations/copies/content";
const KEEPS_A_CONVERSATION = { FAKE_AGENT_CONVERSATION: "keep" };
const FLOWS = {
  "client-report": `description: Collect, write, then send
steps:
  - run: ./scripts/collect.sh
    id: collect
  - skill: research
    id: write
    then: goes-on
  - run: ./scripts/send.sh
    id: send
`,
  "check-links": `description: Read the links, then fix them
steps:
  - run: ./scripts/collect.sh
    id: read
  - run: ./scripts/broken.sh
    id: analyse
  - run: ./scripts/send.sh
    id: fix
`,
} as const;
const SCRIPTS = {
  "collect.sh": '#!/bin/sh\necho "12 accounts collected"\n',
  "broken.sh": '#!/bin/sh\necho "no such page" >&2\nexit 3\n',
  "send.sh": '#!/bin/sh\necho "sent"\n',
} as const;

type Place = { home: TestHome; root: string };

type LostHere = { server: RealServer; home: string; userData: string };

type Archived = { taskId: string; worktree: string };

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

useRealPostgres();

test.setTimeout(240_000);

test.afterEach(() => {
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function preparePlace(): Place {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const skill = join(platform.root, ".claude", "skills", "research");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Do the research.\n");
  commitAll(platform.root, "add a skill");
  const home = prepareTestHome();
  homes.push(home.home);
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  for (const [name, script] of Object.entries(SCRIPTS)) {
    writeFileSync(join(verdikt, "scripts", name), script, { mode: 0o755 });
  }
  return { home, root: platform.root };
}

function archivedList(page: Page): Locator {
  return page.getByRole("list", { name: "Archived" });
}

function archivedTask(page: Page): Locator {
  return page.getByRole("main", { name: "Archived task" });
}

function steps(page: Page): Locator {
  return archivedTask(page).getByRole("list", { name: "Steps" });
}

function step(page: Page, name: string): Locator {
  return steps(page).getByRole("listitem").filter({ hasText: name });
}

function breadcrumb(page: Page): Locator {
  return page.getByRole("navigation", { name: "Breadcrumb" });
}

async function goToArchived(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await expect(archivedList(page)).toBeVisible();
}

async function expectFilteredList(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/archived\?(?=.*\baq=e\b)(?=.*show=tasks)/u);
}

async function startFlow(
  app: ElectronApplication,
  page: Page,
  { place, flow }: { place: Place; flow: keyof typeof FLOWS },
): Promise<Archived> {
  await resize(app, 1280);
  await openNewTask(app, page);
  await addGitRepository(app, page, place.root);
  await prompt(page).fill(`/${flow}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/(?:runs|sessions)\//u);
  const taskId = /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(place.root, taskId);
      return worktree;
    })
    .not.toBe("");
  return { taskId, worktree };
}

function say(file: string, reply: string): void {
  for (const [type, text] of [
    ["user", "Write the report of the week."],
    ["assistant", reply],
  ] as const) {
    appendFileSync(
      file,
      `${JSON.stringify({ type, message: { content: [{ type: "text", text }] } })}\n`,
    );
  }
}

async function endReply(page: Page): Promise<void> {
  await expectTerminalText(page, "fake claude");
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
  await page.keyboard.type(
    `hook Stop ${JSON.stringify({ last_assistant_message: REPLY })}`,
  );
  await page.keyboard.press("Enter");
}

async function playReport(
  app: ElectronApplication,
  page: Page,
  { place, userData }: { place: Place; userData: string },
): Promise<{ task: Archived; conversation: string }> {
  const task = await startFlow(app, page, { place, flow: "client-report" });
  const { file } = conversationFilesOf({
    home: place.home.home,
    worktree: task.worktree,
    userData,
    sessionId: "",
    conversationId: argumentAfter(
      (await nextClaudeStart(0)).args,
      "--session-id",
    ),
  });
  await expect.poll(() => existsSync(file)).toBe(true);
  say(file, REPLY);
  writeTaskDocument(
    join(task.worktree, ".verdikt", "tasks", basename(task.worktree)),
    "report.md",
    REPORT,
  );
  await endReply(page);
  await expect(
    page.getByRole("region", { name: "Flow", exact: true }),
  ).toContainText("Done", { timeout: 60_000 });
  return { task, conversation: file };
}

function loseConversation({
  file,
  userData,
}: {
  file: string;
  userData: string;
}): void {
  for (const folder of ["conversations", "downloaded-conversations"]) {
    rmSync(join(userData, folder), { recursive: true, force: true });
  }
  rmSync(file, { force: true });
}

async function connectToNorthwind(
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

async function expectSent(server: RealServer): Promise<void> {
  await expect
    .poll(async () =>
      (await server.conversationCopies()).map(({ id }) =>
        server.copyContent(String(id)).toString().includes("Twelve accounts"),
      ),
    )
    .toContain(true);
}

async function archive(page: Page, worktree: string): Promise<void> {
  const row = page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 });
  await row.click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Archive/u })
    .click();
  await expect(row).toHaveCount(0);
  await expect
    .poll(() => existsSync(worktree), { timeout: 60_000 })
    .toBe(false);
  const told = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Task archived" });
  await expect(told).toHaveCount(0, { timeout: 30_000 });
}

async function openOnlyArchived(page: Page): Promise<void> {
  await goToArchived(page);
  await archivedList(page).getByRole("link").first().click();
  await expect(archivedTask(page)).toBeVisible();
}

async function expectNothingOverflows(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBe(0);
}

async function narrowShots(page: Page, name: string): Promise<void> {
  await page.setViewportSize(PHONE);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(PHONE.width);
  await expectNothingOverflows(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({
      path: test.info().outputPath("shots", `${name}-360-${colorScheme}.png`),
    });
  }
  await page.setViewportSize(WINDOW);
}

test("a row of Archived opens from the keyboard, and coming back keeps the search, the filter and the place in the list", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await goToArchived(page);
      await page.getByRole("button", { name: "Tasks", exact: true }).click();
      await page.getByRole("textbox", { name: "Search archived" }).fill("e");
      await expectFilteredList(page);
      const offset = (): Promise<number> =>
        archivedList(page).evaluate((list) => list.scrollTop);
      await archivedList(page).evaluate((list) => {
        list.scrollTop = 1500;
      });
      await expect.poll(offset).toBe(1500);
      const row = archivedList(page)
        .getByRole("listitem")
        .filter({ has: page.getByRole("link") })
        .nth(12);
      await row.getByRole("link").focus();
      const title = await archivedList(page).locator("a:focus").innerText();
      await shots(app, page, "archived-list");
      await narrowShots(page, "archived-list");
      const left = await offset();
      await page.keyboard.press("Enter");

      await expect(archivedTask(page)).toContainText(
        title.split("\n")[0] ?? "",
      );
      await expect(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Archived" }),
      ).toHaveAttribute("aria-current", "page");
      await breadcrumb(page).getByRole("link", { name: "Archived" }).click();
      await expectFilteredList(page);
      await expect.poll(offset).toBe(left);

      await archivedList(page)
        .getByRole("link", { name: title })
        .first()
        .click();
      await expect(archivedTask(page)).toBeVisible();
      await page.goBack();
      await expectFilteredList(page);
      await expect.poll(offset).toBe(left);
    },
    { seed: MANY },
  );
});

test("an archived run opens with its steps, its log, its conversation and its document, and nothing starts or comes back for it", async () => {
  const place = preparePlace();
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      const { task, conversation } = await playReport(app, page, {
        place,
        userData,
      });
      await archive(page, task.worktree);
      const starts = claudeStarts().length;

      await openOnlyArchived(page);

      await expect(archivedTask(page)).toContainText(
        process.platform === "darwin"
          ? "Archived, its files are off this Mac"
          : "Archived, its files are off this computer",
      );
      await expect(steps(page).getByRole("listitem")).toHaveCount(3);
      await expect(steps(page).getByRole("link")).toHaveCount(3);
      await scanBothThemes(page);
      await shots(app, page, "task-done");
      await narrowShots(page, "task-done");

      await step(page, "collect").getByRole("link").click();
      await expect(page.getByRole("log")).toContainText(
        "12 accounts collected",
      );
      await scanBothThemes(page);
      await shots(app, page, "step-log");
      await narrowShots(page, "step-log");
      await page.goBack();

      await step(page, "write").getByRole("link").click();
      const said = page.getByRole("log", { name: "Conversation" });
      await expect(said).toContainText("Write the report of the week.");
      await expect(said).toContainText("Twelve accounts grew.");
      await expect(said).not.toContainText("verdikt-step-done");
      await scanBothThemes(page);
      await shots(app, page, "session");
      await narrowShots(page, "session");
      await page.goBack();

      await archivedTask(page)
        .getByRole("link", { name: /report\.md/u })
        .click();
      await expect(
        page.getByRole("main", { name: "Archived document" }),
      ).toContainText("Twelve accounts grew this week.");
      await scanBothThemes(page);
      await shots(app, page, "document");
      await narrowShots(page, "document");

      expect(existsSync(task.worktree)).toBe(false);
      expect(worktreeOnceAdded(place.root, task.taskId)).toBe("");
      expect(claudeStarts()).toHaveLength(starts);

      loseConversation({ file: conversation, userData });
      await openOnlyArchived(page);
      await expect(archivedTask(page)).toContainText(
        "Some steps of this run can't be opened",
      );
      await expect(step(page, "write").getByRole("link")).toHaveCount(0);
      await shots(app, page, "task-partial");
    },
    { home: place.home, env: KEEPS_A_CONVERSATION },
  );
});

test("an archived run that failed says at which step, and leaves the steps it did not reach closed", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const task = await startFlow(app, page, { place, flow: "check-links" });
      await expect(
        page.getByRole("alert").filter({ hasText: /^Step/u }),
      ).toBeVisible({ timeout: 60_000 });
      await archive(page, task.worktree);

      await openOnlyArchived(page);

      await expect(steps(page).getByRole("link")).toHaveCount(2);
      await expect(step(page, "analyse")).toContainText("Failed · exit 3");
      await expect(step(page, "fix")).toContainText("Not reached");
      await shots(app, page, "task-failed");
      await step(page, "analyse").getByRole("link").click();
      await expect(page.getByRole("log")).toContainText("no such page");
      await shots(app, page, "step-failed");
    },
    { home: place.home },
  );
});

test("an archived session opens on what was said in it, and stays among the sessions of its task once that is archived", async () => {
  const { home } = preparePlace();
  const userData = test.info().outputPath("user-data");
  const title = "Write the weekly report";
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      const task = await createTask(app, page, title);
      await openSessionView(page, task, title);
      const conversationId = argumentAfter(
        (await nextClaudeStart(0)).args,
        "--session-id",
      );
      const { file } = conversationFilesOf({
        home: home.home,
        worktree: task.worktree,
        userData,
        sessionId: task.sessionId,
        conversationId,
      });
      await expect.poll(() => existsSync(file)).toBe(true);
      say(file, "Twelve accounts grew.");
      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await typeHook(page, "UserPromptSubmit");
      await typeHook(page, "Stop", {
        last_assistant_message: "Twelve accounts grew.",
      });
      await sessionRow(page, title).click({ button: "right" });
      await page
        .getByRole("menu")
        .getByRole("menuitem", { name: "Archive session" })
        .click();
      await expect(sessionRow(page, title)).toHaveCount(0);

      await goToArchived(page);
      const row = archivedList(page).getByRole("link", { name: title });
      const kept = archivedList(page).getByText("Conversation kept");
      await expect(kept).toBeVisible();
      await scanBothThemes(page);
      await shots(app, page, "archived-list-kept");
      const away = `${file}.away`;
      renameSync(file, away);
      renameSync(join(userData, "conversations"), `${userData}-conversations`);
      await row.click();
      await expect(
        page.getByRole("main", { name: "Archived session" }),
      ).toContainText("Verdikt has no copy of this conversation");
      await goToArchived(page);
      await expect(
        archivedList(page).getByText(
          process.platform === "darwin"
            ? "Not on this Mac"
            : "Not on this computer",
        ),
      ).toBeVisible();
      await expect(kept).toHaveCount(0);
      await scanBothThemes(page);
      await shots(app, page, "archived-list-not-here");
      await narrowShots(page, "archived-list-not-here");
      renameSync(away, file);
      renameSync(`${userData}-conversations`, join(userData, "conversations"));
      await page.reload();
      await row.click();
      await expect(
        page.getByRole("main", { name: "Archived session" }),
      ).toContainText("Twelve accounts grew.");
      await scanBothThemes(page);
      await shots(app, page, "archived-session");
      await narrowShots(page, "archived-session");

      await archive(page, task.worktree);
      await goToArchived(page);
      await archivedList(page).getByRole("link").first().click();
      const sessions = archivedTask(page).getByRole("region", {
        name: "Sessions",
      });
      await expect(sessions.getByRole("link", { name: title })).toBeVisible();
      await scanBothThemes(page);
      await shots(app, page, "task-sessions");
      await narrowShots(page, "task-sessions");
    },
    { home, env: KEEPS_A_CONVERSATION },
  );
});

test("a document this computer kept no copy of is downloaded from the organisation when it is opened", async () => {
  await withRealServer(async (server) => {
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await connectToNorthwind(app, server);
        const created = await createTask(app, page, "Write the client report");
        writeTaskDocument(created.taskFolder, "report.md", REPORT);
        await expect
          .poll(
            async () =>
              rowsOf(await server.dump(), "document").map((row) =>
                basename(String(row.path)),
              ),
            { timeout: 60_000 },
          )
          .toContain("report.md");
        await archive(page, created.worktree);
        rmSync(join(userData, "archived-documents"), {
          recursive: true,
          force: true,
        });
        await openOnlyArchived(page);
        const document = archivedTask(page).getByRole("link", {
          name: /report\.md/u,
        });
        await expect(document).toBeVisible();

        const release = await server.holdDocuments();
        await document.click();
        await expect(
          page.getByText("Downloading from Northwind"),
        ).toBeVisible();
        await scanBothThemes(page);
        await shots(app, page, "document-downloading");
        await release();

        await expect(
          page.getByRole("main", { name: "Archived document" }),
        ).toContainText("Twelve accounts grew this week.");
      },
      { env: KEEPS_A_CONVERSATION },
    );
  });
});

test("a conversation only the organisation has is asked for when it is opened, not before, and is then read without the network", async () => {
  await withRealServer(async (server) => {
    const place = preparePlace();
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await connectToNorthwind(app, server);
        const { task, conversation } = await playReport(app, page, {
          place,
          userData,
        });
        await expectSent(server);
        await archive(page, task.worktree);
        loseConversation({ file: conversation, userData });
        const write = step(page, "write").getByRole("link");
        const mark = server.mark();

        await server.stop();
        await openOnlyArchived(page);
        await expect(archivedTask(page)).toContainText(
          "Connect to Northwind to open the conversations of this run.",
        );
        await expect(write).toHaveCount(0);
        await scanBothThemes(page);
        await shots(app, page, "run-server-away");
        await narrowShots(page, "run-server-away");
        await server.restart();
        await archivedTask(page).getByRole("button", { name: "Retry" }).click();

        await expect(write).toBeVisible();
        const away = page
          .getByRole("status")
          .filter({ hasText: "Can't reach" });
        const retry = away.getByRole("button", { name: "Retry" });
        await expect(async () => {
          if (await retry.isVisible()) await retry.click({ timeout: 1000 });
          await expect(away).toHaveCount(0, { timeout: 5000 });
        }).toPass();
        await write.hover();
        await scanBothThemes(page);
        await shots(app, page, "run-on-server");
        await narrowShots(page, "run-on-server");
        expect(server.requestsSince(mark, CONTENT_PATH)).toBe(0);

        const release = await server.holdConversationChunks();
        await write.click();
        await expect(
          page.getByText("Downloading from Northwind"),
        ).toBeVisible();
        await scanBothThemes(page);
        await shots(app, page, "conversation-downloading");
        await narrowShots(page, "conversation-downloading");
        await release();

        const said = page.getByRole("log", { name: "Conversation" });
        await expect(said).toContainText("Twelve accounts grew.");
        await expect(said).not.toContainText("verdikt-step-done");
        await expect(
          page.getByText("Read-only. Restore it to continue the conversation."),
        ).toBeVisible();
        await scanBothThemes(page);
        await shots(app, page, "conversation-downloaded");
        await narrowShots(page, "conversation-downloaded");
        const downloads = server.requestsSince(mark, CONTENT_PATH);
        expect(downloads).toBeGreaterThan(0);

        await server.stop();
        await openOnlyArchived(page);
        await write.click();
        await expect(said).toContainText("Twelve accounts grew.");
        await server.restart();
        expect(server.requestsSince(mark, CONTENT_PATH)).toBe(downloads);

        loseConversation({ file: conversation, userData });
        await server.pruneConversations();
        await openOnlyArchived(page);
        await expect(archivedTask(page)).toContainText(
          "Northwind no longer has the conversations of this run.",
        );
        await expect(write).toHaveCount(0);
        await shots(app, page, "run-pruned");
        await narrowShots(page, "run-pruned");
      },
      { home: place.home, env: KEEPS_A_CONVERSATION },
    );
  });
});

async function archiveWithoutItsConversation(
  app: ElectronApplication,
  page: Page,
  { server, home, userData }: LostHere,
): Promise<{ file: string; conversationId: string }> {
  const task = await createTask(app, page, LOST_TITLE);
  await openSessionView(page, task, LOST_TITLE);
  const conversationId = argumentAfter(
    (await nextClaudeStart(0)).args,
    "--session-id",
  );
  const { file } = conversationFilesOf({
    home,
    worktree: task.worktree,
    userData,
    sessionId: task.sessionId,
    conversationId,
  });
  await expect.poll(() => existsSync(file)).toBe(true);
  say(file, "Twelve accounts grew.");
  await endReply(page);
  await expectSent(server);
  await archive(page, task.worktree);
  loseConversation({ file, userData });
  await openOnlyArchived(page);
  return { file, conversationId };
}

async function expectResumed(
  starts: number,
  { file, conversationId }: { file: string; conversationId: string },
): Promise<void> {
  const { args } = await nextClaudeStart(starts);
  expect(argumentAfter(args, "--resume")).toBe(conversationId);
  expect(readFileSync(file, "utf8")).toContain("Twelve accounts grew.");
}

test("a task whose conversation only the organisation has goes on from it once restored", async () => {
  await withRealServer(async (server) => {
    const { home } = preparePlace();
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await connectToNorthwind(app, server);
        const lost = await archiveWithoutItsConversation(app, page, {
          server,
          home: home.home,
          userData,
        });
        await scanBothThemes(page);
        await shots(app, page, "sessions-on-server");
        await narrowShots(page, "sessions-on-server");
        await archivedTask(page)
          .getByRole("region", { name: "Sessions" })
          .getByRole("link", { name: LOST_TITLE })
          .click();
        await expect(
          page.getByRole("log", { name: "Conversation" }),
        ).toContainText("Twelve accounts grew.");
        const starts = claudeStarts().length;
        await page.getByRole("button", { name: "Restore" }).click();

        await expectResumed(starts, lost);
        await expectTerminalText(page, "fake claude");
        await shots(app, page, "restored-from-server");
      },
      { home, env: KEEPS_A_CONVERSATION },
    );
  });
});

test("a task restored while the server is away says to connect, then goes on from its conversation", async () => {
  await withRealServer(async (server) => {
    const { home } = preparePlace();
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await connectToNorthwind(app, server);
        const lost = await archiveWithoutItsConversation(app, page, {
          server,
          home: home.home,
          userData,
        });
        const starts = claudeStarts().length;
        await server.stop();
        await page.getByRole("button", { name: "Restore" }).click();
        await sessionRow(page, LOST_TITLE).click({ timeout: 60_000 });
        const away = page
          .getByRole("alert")
          .filter({ hasText: "only its server has it" });
        await expect(async () => {
          const resume = page.getByRole("button", { name: "Resume" });
          if (await resume.isVisible()) await resume.click({ timeout: 1000 });
          await expect(away).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 60_000 });
        await scanBothThemes(page);
        await shots(app, page, "restored-server-away");
        await narrowShots(page, "restored-server-away");
        expect(existsSync(lost.file)).toBe(false);
        expect(claudeStarts()).toHaveLength(starts);

        await server.restart();
        await expect(async () => {
          if (await away.isVisible()) {
            await away.getByRole("button", { name: "Retry" }).click();
          }
          await expect(away).toHaveCount(0, { timeout: 5000 });
        }).toPass({ timeout: 60_000 });
        await expectResumed(starts, lost);
      },
      { home, env: KEEPS_A_CONVERSATION },
    );
  });
});
