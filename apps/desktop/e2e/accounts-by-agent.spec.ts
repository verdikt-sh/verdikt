import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
  accountsOf,
  addAccountOf,
  type AgentLabel,
  changeAccount,
  closeSettings,
  openAgents,
  pickAccount,
  WORK_ACCOUNT,
} from "./accounts-screen.js";
import {
  fakeClaudeAccounts,
  TERMINAL_ACCOUNT,
} from "./fake-claude-accounts.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { fakeGrok, grokRuns } from "./fake-grok.js";
import { finishSignIn } from "./fake-program.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  choose,
  openNewTask,
  scanBothThemes,
  submitSession,
} from "./new-task-screen.js";
import { connectTo, useRealPostgres, withRealServer } from "./real-server.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  openApp,
  openOrganization,
  openSpaceMenu,
  sidebar,
} from "./server-screen.js";
import { leaveSettings, OWNER } from "./sync-screen.js";
import { openedExternally, stubOpenExternal } from "./terminal-links.js";
import { expectTerminalText } from "./terminal-screen.js";

const A_JOURNEY = 480_000;
const PROMPT = "Fix the login";
const CODEX_PAGE = "https://example.com/codex/authorize";

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

type Journey = {
  agent: AgentLabel;
  command: string;
  opened: string[];
  conversations: string;
  runs: () => { account: string; conversation: string }[];
};

const JOURNEYS: Journey[] = [
  {
    agent: "Codex",
    command: "codex",
    opened: [CODEX_PAGE],
    conversations: ".codex/sessions",
    runs: codexRuns,
  },
  {
    agent: "Grok",
    command: "grok",
    opened: [],
    conversations: ".grok/agent-host",
    runs: grokRuns,
  },
];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function repository(): string {
  const made = repoWithoutLaunch();
  scratch.push(made);
  return made.root;
}

function keptText(folder: string, conversation: string): string {
  if (!existsSync(folder)) return "";
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => file.includes(conversation))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
}

async function startSession(
  app: ElectronApplication,
  page: Page,
  { agent, command }: Pick<Journey, "agent" | "command">,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, repository());
  await choose(page, "Agent", new RegExp(`^${agent}`, "u"));
  await submitSession(page, PROMPT);
  await expectTerminalText(page, `fake ${command} did: ${PROMPT}`);
}

useRealPostgres();

for (const { agent, command, opened, conversations, runs } of JOURNEYS) {
  test(`a second account of ${agent} is added, given to an organization, and its sessions start on it and follow a change of account`, async () => {
    test.setTimeout(A_JOURNEY);
    const claude = fakeClaudeAccounts();
    const home = prepareTestHome();
    homes.push(home.home);
    const env = {
      ...claude.env,
      PATH: [fakeCodex(), fakeGrok(), claude.env.PATH ?? ""].join(":"),
    };
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          await stubOpenExternal(app);
          const page = await openApp(app, "light");
          await openOrganization(app, page);
          await connectTo(page, northwind, OWNER);
          await expect(page.getByRole("heading", { level: 1 })).toHaveText(
            "Northwind",
          );
          await leaveSettings(page);

          await openAgents(page);
          await expect(accountsOf(page, agent)).toContainText(TERMINAL_ACCOUNT);
          await expect(accountOf(page, "Northwind", agent)).toHaveCount(0);
          const adding = await addAccountOf(page, agent);
          await expect(
            adding.getByRole("button", { name: "Copy the link" }),
          ).toBeEnabled();
          await expect(
            adding.getByRole("button", { name: "Enter a code" }),
          ).toHaveCount(0);
          expect(await openedExternally(app)).toEqual(opened);
          finishSignIn(command, WORK_ACCOUNT);
          await expect(accountsOf(page, agent)).toContainText(WORK_ACCOUNT);
          await expect(adding).toHaveCount(0);

          await expect(accountOf(page, "Northwind", agent)).toContainText(
            TERMINAL_ACCOUNT,
          );
          await pickAccount(page, {
            space: "Northwind",
            email: WORK_ACCOUNT,
            agent,
          });
          await expect(accountOf(page, "Northwind", agent)).toContainText(
            WORK_ACCOUNT,
          );
          await expect(accountOf(page, "Personal", agent)).toContainText(
            TERMINAL_ACCOUNT,
          );
          await expect(accountOf(page, "Northwind", "Claude")).toHaveCount(0);
          await scanBothThemes(page);
          await closeSettings(page);

          await startSession(app, page, { agent, command });
          await expect(accountShown(page, WORK_ACCOUNT, agent)).toBeVisible();
          const [first] = runs();
          expect(first?.account).toBe(WORK_ACCOUNT);

          await openAgents(page);
          await changeAccount(page, {
            space: "Northwind",
            email: TERMINAL_ACCOUNT,
            agent,
            running: "Restart it now",
          });
          await expect.poll(() => runs().length).toBe(2);
          expect(runs()[1]).toMatchObject({
            account: TERMINAL_ACCOUNT,
            conversation: first?.conversation,
          });
          expect(
            keptText(
              join(home.home, conversations),
              String(first?.conversation),
            ),
          ).toContain(PROMPT);
          await closeSettings(page);

          const menu = await openSpaceMenu(page, "Northwind");
          await menu.getByRole("menuitemradio", { name: "Personal" }).click();
          await expect(
            sidebar(page)
              .locator("footer")
              .getByRole("button", { name: "Personal" }),
          ).toBeVisible();
          await openAgents(page);
          await pickAccount(page, {
            space: "Personal",
            email: WORK_ACCOUNT,
            agent,
          });
          await expect(accountOf(page, "Personal", agent)).toContainText(
            WORK_ACCOUNT,
          );
          await closeSettings(page);
          await startSession(app, page, { agent, command });
          expect(runs()[2]?.account).toBe(WORK_ACCOUNT);
        },
        { env, home },
      );
    });
  });
}
