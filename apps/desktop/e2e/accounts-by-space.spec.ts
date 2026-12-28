import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import {
  accountOf,
  accountShown,
  addAccount,
  changeAccount,
  changeQuestion,
  closeSettings,
  keepButton,
  openAgents,
  pickAccount,
  switchButton,
  WORK_ACCOUNT,
} from "./accounts-screen.js";
import {
  cleanCreatedTasks,
  createTask,
  type CreatedTask,
} from "./created-task.js";
import {
  type AccountClaude,
  type AccountStart,
  fakeClaudeAccounts,
  SIGN_IN_PAGE,
  TERMINAL_ACCOUNT,
} from "./fake-claude-accounts.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  prompt,
  submitSession,
} from "./new-task-screen.js";
import { connectTo, useRealPostgres, withRealServer } from "./real-server.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  confirmMove,
  moveQuestion,
  openApp,
  openOrganization,
  openSpaceMenu,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { openSessionView, sessionRow } from "./session-screen.js";
import { showTaskView, taskRow, typeHook } from "./session-status-screen.js";
import { leaveSettings, OWNER } from "./sync-screen.js";
import { openedExternally, stubOpenExternal } from "./terminal-links.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const A_JOURNEY = 480_000;
const NO_START_MS = 1500;
const OTHER_ACCOUNT = "sam@example.com";
const IN_NORTHWIND = "Rate card for Northwind";
const IN_PERSONAL = "Notes kept on this device";

const RESEARCH_FLOW = `description: Research
steps:
  - skill: research
`;

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.afterEach(() => {
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function repoWithResearchFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const skill = join(platform.root, ".claude", "skills", "research");
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(skill, { recursive: true });
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Do the research.\n");
  writeFileSync(join(flows, "demo.yaml"), RESEARCH_FLOW);
  return platform;
}

async function connect(
  app: ElectronApplication,
  page: Page,
  server: Parameters<typeof connectTo>[1],
): Promise<void> {
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Northwind");
  await leaveSettings(page);
}

async function showSpace(
  page: Page,
  { from, to }: { from: string; to: string },
): Promise<void> {
  const menu = await openSpaceMenu(page, from);
  await menu.getByRole("menuitemradio", { name: to }).click();
  await expect(
    sidebar(page).locator("footer").getByRole("button", { name: to }),
  ).toBeVisible();
}

function conversationOf(
  start: AccountStart,
  { home, worktree }: { home: string; worktree: string },
): string[] {
  const file = join(
    start.config === "" ? join(home, ".claude") : start.config,
    "projects",
    worktree.replaceAll(/[^a-zA-Z0-9]/gu, "-"),
    `${start.conversation}.jsonl`,
  );
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => String(Reflect.get(Object(JSON.parse(line)), "type")))
    : [];
}

async function nextStart(
  claude: AccountClaude,
  seen: number,
): Promise<AccountStart> {
  await expect.poll(() => claude.starts().length).toBe(seen + 1);
  const start = claude.starts()[seen];
  if (start === undefined) {
    throw new Error("the fake claude reported no start");
  }
  return start;
}

async function startsNothingMore(
  page: Page,
  claude: AccountClaude,
  starts: number,
): Promise<void> {
  await page.waitForTimeout(NO_START_MS);
  expect(claude.starts()).toHaveLength(starts);
}

async function expectRunsOn(page: Page, email: string): Promise<void> {
  await expect(accountShown(page, email)).toBeVisible();
  await expectTerminalText(page, "fake claude");
  await expect(terminalScreen(page)).not.toContainText("No conversation found");
}

async function openSession(
  page: Page,
  task: CreatedTask,
  title: string,
): Promise<void> {
  await openSessionView(page, task, new RegExp(`^${title}`, "u"));
}

async function startTask(
  app: ElectronApplication,
  page: Page,
  title: string,
): Promise<CreatedTask> {
  const task = await createTask(app, page, title);
  await openSession(page, task, title);
  return task;
}

test.describe("against a real server", () => {
  useRealPostgres();

  test("starts the sessions of each space with its account, and a change of account keeps, restarts or asks the running ones", async () => {
    test.setTimeout(A_JOURNEY);
    const claude = fakeClaudeAccounts();
    const home = prepareTestHome();
    homes.push(home.home);
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          await stubOpenExternal(app);
          const page = await openApp(app, "light");
          await connect(app, page, northwind);

          await openAgents(page);
          await expect(accountOf(page, "Northwind")).toHaveCount(0);
          await addAccount(page, WORK_ACCOUNT);
          expect(await openedExternally(app)).toEqual([SIGN_IN_PAGE]);
          await expect(accountOf(page, "Personal")).toContainText(
            TERMINAL_ACCOUNT,
          );
          await expect(accountOf(page, "Northwind")).toContainText(
            TERMINAL_ACCOUNT,
          );
          await pickAccount(page, { space: "Northwind", email: WORK_ACCOUNT });
          await expect(accountOf(page, "Northwind")).toContainText(
            WORK_ACCOUNT,
          );
          await closeSettings(page);

          const shared = await startTask(app, page, IN_NORTHWIND);
          const first = await nextStart(claude, 0);
          expect(first).toMatchObject({ email: WORK_ACCOUNT, resumed: false });
          expect(first.config).toContain(test.info().outputPath("user-data"));
          const inNorthwind = { home: home.home, worktree: shared.worktree };
          await expectRunsOn(page, WORK_ACCOUNT);
          await typeHook(page, "UserPromptSubmit");

          await showSpace(page, { from: "Northwind", to: "Personal" });
          await startTask(app, page, IN_PERSONAL);
          expect(await nextStart(claude, 1)).toMatchObject({
            email: TERMINAL_ACCOUNT,
            config: "",
            resumed: false,
          });

          await openAgents(page);
          const toTerminal = { space: "Northwind", email: TERMINAL_ACCOUNT };
          const toWork = { space: "Northwind", email: WORK_ACCOUNT };
          await pickAccount(page, toTerminal);
          const question = changeQuestion(page, toTerminal);
          await expect(question).toContainText("1 session is running");
          await expect(question).toContainText("1 reply is interrupted");
          await page.keyboard.press("Escape");
          await expect(question).toHaveCount(0);
          await expect(accountOf(page, "Northwind")).toContainText(
            WORK_ACCOUNT,
          );

          await changeAccount(page, {
            ...toTerminal,
            running: "Keep it running",
          });
          await startsNothingMore(page, claude, 2);
          await pickAccount(page, toWork);
          await expect(accountOf(page, "Northwind")).toContainText(
            WORK_ACCOUNT,
          );

          await changeAccount(page, {
            ...toTerminal,
            running: "Restart it now",
          });
          const restarted = await nextStart(claude, 2);
          expect(restarted).toEqual({
            email: TERMINAL_ACCOUNT,
            config: "",
            conversation: first.conversation,
            resumed: true,
          });
          await expect
            .poll(() => conversationOf(restarted, inNorthwind))
            .toEqual(["user", "resumed"]);
          await closeSettings(page);
          await showSpace(page, { from: "Personal", to: "Northwind" });
          await openSession(page, shared, IN_NORTHWIND);
          await expectRunsOn(page, TERMINAL_ACCOUNT);
          await startsNothingMore(page, claude, 3);
          await typeHook(page, "Stop");

          await openAgents(page);
          await changeAccount(page, {
            ...toWork,
            running: "Decide in the session",
          });
          await closeSettings(page);
          await openSession(page, shared, IN_NORTHWIND);
          await expect(switchButton(page, WORK_ACCOUNT)).toBeVisible();
          await keepButton(page, TERMINAL_ACCOUNT).click();
          await expect(keepButton(page, TERMINAL_ACCOUNT)).toHaveCount(0);
          await startsNothingMore(page, claude, 3);
          await expect(accountShown(page, TERMINAL_ACCOUNT)).toBeVisible();

          await openAgents(page);
          await pickAccount(page, toTerminal);
          await expect(accountOf(page, "Northwind")).toContainText(
            TERMINAL_ACCOUNT,
          );
          await changeAccount(page, {
            ...toWork,
            running: "Decide in the session",
          });
          await closeSettings(page);
          await openSession(page, shared, IN_NORTHWIND);
          await switchButton(page, WORK_ACCOUNT).click();
          const switched = await nextStart(claude, 3);
          expect(switched).toEqual({
            email: WORK_ACCOUNT,
            config: first.config,
            conversation: first.conversation,
            resumed: true,
          });
          await expect(switchButton(page, WORK_ACCOUNT)).toHaveCount(0);
          await expectRunsOn(page, WORK_ACCOUNT);
          await expect
            .poll(() => conversationOf(switched, inNorthwind))
            .toEqual(["user", "resumed", "resumed"]);
          await startsNothingMore(page, claude, 4);
        },
        { env: claude.env, home },
      );
    });
  });

  test("asks once which account an organization joined later uses, and a task moved to Personal takes the account of Personal with its conversation", async () => {
    test.setTimeout(A_JOURNEY);
    const claude = fakeClaudeAccounts();
    const home = prepareTestHome();
    homes.push(home.home);
    const platform = repoWithoutLaunch();
    scratch.push(platform);
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          await stubOpenExternal(app);
          const page = await openApp(app, "light");
          await openAgents(page);
          await addAccount(page, WORK_ACCOUNT);
          await closeSettings(page);
          await connect(app, page, northwind);

          await openNewTask(app, page);
          await addGitRepository(app, page, platform.root);
          await prompt(page).fill(IN_NORTHWIND);
          await page.keyboard.press("ControlOrMeta+Enter");
          const question = page.getByRole("dialog", {
            name: "Which Claude account for Northwind?",
          });
          await expect(question).toBeVisible();
          await expect(
            question.getByRole("radio", { checked: true }),
          ).toHaveCount(0);
          await expect(
            question.getByRole("button", { name: /^Launch/u }),
          ).toBeDisabled();
          await startsNothingMore(page, claude, 0);
          await question.getByRole("radio", { name: WORK_ACCOUNT }).click();
          await question.getByRole("button", { name: /^Launch/u }).click();

          const first = await nextStart(claude, 0);
          expect(first.email).toBe(WORK_ACCOUNT);
          await expectRunsOn(page, WORK_ACCOUNT);
          await typeHook(page, "Stop");
          const task = /tasks\/([^/]+)\/sessions\/([^/?]+)/u.exec(page.url());

          await page
            .getByRole("tree", { name: "Tasks" })
            .getByRole("treeitem", { level: 2, name: "New session" })
            .click();
          await prompt(page).fill("Second look");
          await page.keyboard.press("ControlOrMeta+Enter");
          expect((await nextStart(claude, 1)).email).toBe(WORK_ACCOUNT);
          await expect(question).toHaveCount(0);

          await showTaskView(page, IN_NORTHWIND);
          await page
            .getByRole("banner")
            .getByRole("button", { name: "More actions" })
            .click();
          await page
            .getByRole("menuitem", { name: "Move to Personal" })
            .click();
          await expect(moveQuestion(page, "Personal")).toContainText(
            `From their next start, its Claude sessions use ${TERMINAL_ACCOUNT}, the account of Personal.`,
          );
          await confirmMove(page, "Personal");
          await page
            .getByRole("region", { name: "Notifications" })
            .getByRole("listitem")
            .filter({ hasText: "Moved to Personal" })
            .getByRole("button", { name: "Open" })
            .click();
          await startsNothingMore(page, claude, 2);
          await page
            .getByRole("button", { name: "Turn off", exact: true })
            .click();
          await expect(taskRow(page, `${IN_NORTHWIND}, off`)).toBeVisible();

          await sessionRow(page, `${IN_NORTHWIND}, off`).click();
          expect(await nextStart(claude, 2)).toEqual({
            email: TERMINAL_ACCOUNT,
            config: "",
            conversation: first.conversation,
            resumed: true,
          });
          await expect(page).toHaveURL(new RegExp(String(task?.[2]), "u"));
          await expectRunsOn(page, TERMINAL_ACCOUNT);
        },
        { env: claude.env, home },
      );
    });
  });
});

test("a session whose account is signed out waits, across a restart of the app, and starts by itself once that account is signed in again or its space takes another one", async () => {
  test.setTimeout(A_JOURNEY);
  const claude = fakeClaudeAccounts();
  const home = prepareTestHome();
  homes.push(home.home);
  const userData = test.info().outputPath("user-data");
  const options = { env: claude.env, home };
  const created = await withApp(
    userData,
    async (app) => {
      await stubOpenExternal(app);
      const page = await openApp(app, "light");
      await openAgents(page);
      await addAccount(page, WORK_ACCOUNT);
      await pickAccount(page, { space: "Personal", email: WORK_ACCOUNT });
      await expect(accountOf(page, "Personal")).toContainText(WORK_ACCOUNT);
      await closeSettings(page);
      const task = await startTask(app, page, IN_PERSONAL);
      expect((await nextStart(claude, 0)).email).toBe(WORK_ACCOUNT);
      await expectRunsOn(page, WORK_ACCOUNT);
      await typeHook(page, "Stop");
      return task;
    },
    options,
  );
  claude.signOut(WORK_ACCOUNT);

  await withApp(
    userData,
    async (app) => {
      await stubOpenExternal(app);
      const page = await reopenApp(app);
      await sessionRow(page, new RegExp(`^${IN_PERSONAL}`, "u")).click();
      await expect(page).toHaveURL(new RegExp(created.sessionId, "u"));
      const waiting = page.getByRole("alert").filter({
        hasText: `${WORK_ACCOUNT} is signed out, so this session didn't start.`,
      });
      await expect(waiting).toBeVisible();
      await expect(
        accountShown(page, `${WORK_ACCOUNT}, signed out`),
      ).toBeVisible();
      await startsNothingMore(page, claude, 1);

      await waiting.getByRole("button", { name: "Sign in again" }).click();
      await expect(
        page.getByText("Finish in your browser. The session starts by itself."),
      ).toBeVisible();
      await expect.poll(() => openedExternally(app)).toEqual([SIGN_IN_PAGE]);
      claude.finishInBrowser(OTHER_ACCOUNT);
      await expect(
        page.getByText(
          `The browser signed in ${OTHER_ACCOUNT}, not ${WORK_ACCOUNT}.`,
        ),
      ).toBeVisible();
      await startsNothingMore(page, claude, 1);

      await page.getByRole("button", { name: "Try again" }).click();
      await expect
        .poll(() => openedExternally(app))
        .toEqual([SIGN_IN_PAGE, SIGN_IN_PAGE]);
      claude.finishInBrowser(WORK_ACCOUNT);
      expect(await nextStart(claude, 1)).toMatchObject({
        email: WORK_ACCOUNT,
        resumed: true,
      });
      await expectRunsOn(page, WORK_ACCOUNT);
      await expect(waiting).toHaveCount(0);
    },
    options,
  );
  claude.signOut(WORK_ACCOUNT);

  await withApp(
    userData,
    async (app) => {
      await stubOpenExternal(app);
      const page = await reopenApp(app);
      const row = sessionRow(page, new RegExp(`^${IN_PERSONAL}`, "u"));
      await row.click();
      await expect(
        accountShown(page, `${WORK_ACCOUNT}, signed out`),
      ).toBeVisible();
      await startsNothingMore(page, claude, 2);

      await openAgents(page);
      const toTerminal = { space: "Personal", email: TERMINAL_ACCOUNT };
      await pickAccount(page, toTerminal);
      await expect(accountOf(page, "Personal")).toContainText(TERMINAL_ACCOUNT);
      await expect(changeQuestion(page, toTerminal)).toHaveCount(0);
      expect(await nextStart(claude, 2)).toMatchObject({
        email: TERMINAL_ACCOUNT,
        config: "",
        resumed: true,
      });
      await closeSettings(page);
      await row.click();
      await expectRunsOn(page, TERMINAL_ACCOUNT);
      await startsNothingMore(page, claude, 3);
    },
    options,
  );
});

test("an account stays while a flow step runs on it, and the dialog that removes it says why", async () => {
  test.setTimeout(A_JOURNEY);
  const claude = fakeClaudeAccounts();
  const home = prepareTestHome();
  homes.push(home.home);
  const platform = repoWithResearchFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await stubOpenExternal(app);
      const page = await openApp(app, "light");
      await openAgents(page);
      await addAccount(page, WORK_ACCOUNT);
      await pickAccount(page, { space: "Personal", email: WORK_ACCOUNT });
      await expect(accountOf(page, "Personal")).toContainText(WORK_ACCOUNT);
      await closeSettings(page);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, "/demo add a button");
      expect((await nextStart(claude, 0)).email).toBe(WORK_ACCOUNT);
      await expectRunsOn(page, WORK_ACCOUNT);

      await openAgents(page);
      const actions = page.getByRole("button", {
        name: `Actions for ${WORK_ACCOUNT}`,
        exact: true,
      });
      await actions.click();
      await page.getByRole("menuitem", { name: /^Remove/u }).click();
      const removal = page.getByRole("dialog", {
        name: `Remove ${WORK_ACCOUNT}?`,
      });
      const remove = removal.getByRole("button", { name: /^Remove/u });
      await remove.click();
      await expect(removal).toContainText(
        "A flow step is running on this account. Remove it once the step ends.",
      );
      await expect(remove).toBeDisabled();
      await removal.getByRole("button", { name: /^Cancel/u }).click();
      await expect(removal).toHaveCount(0);
      await expect(actions).toBeVisible();
      await expect(accountOf(page, "Personal")).toContainText(WORK_ACCOUNT);
      await startsNothingMore(page, claude, 1);
    },
    { env: claude.env, home },
  );
});
