import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import {
  accountShown,
  accountsOf,
  addAccount,
  closeSettings,
  openAgents,
  WORK_ACCOUNT,
} from "./accounts-screen.js";
import {
  fakeClaudeAccounts,
  TERMINAL_ACCOUNT,
} from "./fake-claude-accounts.js";
import { fakeClaude } from "./fake-claude.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { fakeGrok, grokRuns } from "./fake-grok.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  choose,
  heading,
  menuButton,
  openNewTask,
  prompt,
  scanBothThemes,
  submitSession,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { resumeButton } from "./session-screen.js";
import { askToQuit, headerGlyph, quitDialog } from "./session-status-screen.js";
import { stubOpenExternal } from "./terminal-links.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const APP_URL = "verdikt-app://app/";
const PATH_WITHOUT_AGENTS = "/usr/bin:/bin:/usr/sbin:/sbin";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repository(): string {
  const made = repoWithoutLaunch();
  scratch.push(made);
  return made.root;
}

function bothAgents(more: Record<string, string> = {}): Record<string, string> {
  const claude = fakeClaude();
  return {
    ...claude,
    ...more,
    PATH: [fakeCodex(), claude.PATH ?? ""].join(":"),
  };
}

function effortOf(page: Page, agent: string): Locator {
  return page.getByRole("radiogroup", {
    name: `Default effort of ${agent}`,
    exact: true,
  });
}

function writeSkill(root: string, path: string, description: string): void {
  mkdirSync(join(root, path), { recursive: true });
  writeFileSync(
    join(root, path, "SKILL.md"),
    `---\ndescription: ${description}\n---\n`,
  );
}

async function saysInTerminal(page: Page, line: string): Promise<void> {
  await focusTerminal(page);
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
}

test("New task starts the agent chosen in it, keeps the choices of each agent and the prompt, and resumes the conversation of Codex once the app reopens", async () => {
  const root = repository();
  const home = prepareTestHome();
  const userData = test.info().outputPath("user-data");
  const env = bothAgents();
  const { taskId, sessionId } = await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await prompt(page).fill("Fix the login");
      await choose(page, "Permissions", /^Ask/u);
      await choose(page, "Agent", /^Codex/u);
      await expect(prompt(page)).toHaveValue("Fix the login");
      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Default",
      );
      await choose(page, "Model", /^GPT-5\.5 mini/u);
      await choose(page, "Agent", /^Claude Code/u);
      await expect(menuButton(page, "Permissions")).toHaveAccessibleName(
        "Permissions: Ask",
      );
      await choose(page, "Agent", /^Codex/u);
      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: GPT-5.5 mini",
      );

      const started = await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake codex did: Fix the login");
      await expect(page.getByRole("banner").getByText("Codex")).toBeVisible();
      await expect(page.getByText("No status")).toHaveCount(0);
      expect(codexRuns()[0]?.args).toContain("gpt-5.5-mini");
      await scanBothThemes(page);
      return started;
    },
    { env, home },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await page.goto(`${APP_URL}tasks/${taskId}/sessions/${sessionId}`);
      await resumeButton(page).click();
      await expect.poll(() => codexRuns().length).toBe(2);
      expect(codexRuns()[1]?.args).toContain("resume");
    },
    { env, home },
  );
});

test("with Codex alone, First launch lets the user in, New task starts it without asking for an agent, and Settings offers nothing of Claude", async () => {
  const root = repository();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page.getByRole("status")).toHaveText(/^Codex/u);
      await page.getByRole("link", { name: /Open Verdikt/u }).click();

      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await expect(menuButton(page, "Agent")).toHaveCount(0);
      await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake codex did: Fix the login");

      await page.goto(`${APP_URL}settings/agents`);
      await expect(effortOf(page, "Codex")).toBeVisible();
      await expect(effortOf(page, "Claude Code")).toHaveCount(0);
      const accounts = page.getByRole("region", { name: "Agent accounts" });
      await expect(accountsOf(page, "Codex")).toContainText(TERMINAL_ACCOUNT);
      await expect(accounts).not.toContainText("Claude");
      await page.goto(`${APP_URL}settings/general`);
      await expect(
        page.getByRole("switch", { name: "Post with the GitHub CLI" }),
      ).toBeVisible();
      await expect(
        page.getByRole("radiogroup", { name: "Who writes the issue" }),
      ).toContainText("Codex");
    },
    {
      env: {
        PATH: [fakeCodex(), PATH_WITHOUT_AGENTS].join(":"),
        VERDIKT_FIRST_LAUNCH: "ask",
      },
    },
  );
});

test("with Codex alone, a flow that names no agent and asks for a model of Claude plays with Codex, and says so before the launch", async () => {
  const root = repository();
  writeSkill(root, ".claude/skills/tidy", "Tidies the code.");
  mkdirSync(join(root, ".verdikt/flows"), { recursive: true });
  writeFileSync(
    join(root, ".verdikt/flows/clean.yaml"),
    "description: Tidy up\nmodel: opus\nsteps:\n  - skill: tidy\n",
  );
  commitAll(root, "add the flow");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await prompt(page).fill("/clean the login");
      await expect(
        page.getByText(
          "This flow asks for opus, which Codex does not have. It runs with its default model instead.",
        ),
      ).toBeVisible();
      await scanBothThemes(page);

      await submitSession(page, "/clean the login");
      await expect.poll(() => codexRuns().length).toBe(1);
      expect(codexRuns()[0]?.args).not.toContain("opus");
    },
    {
      env: {
        PATH: [fakeCodex({}, { trusts: root }), PATH_WITHOUT_AGENTS].join(":"),
      },
    },
  );
});

test("an agent installed while the app runs is found when its window comes back, and can then be the default one", async () => {
  const bin = test.info().outputPath("bin");
  mkdirSync(bin, { recursive: true });
  const env = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.goto(`${APP_URL}settings/agents`);
      const others = page.getByRole("region", { name: "Add an agent" });
      await expect(others.getByText("Codex", { exact: true })).toBeVisible();
      const choice = page.getByRole("radiogroup", { name: "Default agent" });
      await expect(choice).toHaveCount(0);

      symlinkSync(join(fakeCodex(), "codex"), join(bin, "codex"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));

      await expect(choice.getByRole("radio", { name: "Claude" })).toBeChecked();
      await choice.getByRole("radio", { name: "Codex" }).click();
      await expect(choice.getByRole("radio", { name: "Codex" })).toBeChecked();
      await scanBothThemes(page);
    },
    { env: { ...env, PATH: [bin, env.PATH ?? ""].join(":") } },
  );
});

test("with several Claude accounts, New task and a session name an account for Claude and none for Codex", async () => {
  const root = repository();
  const claude = fakeClaudeAccounts();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await stubOpenExternal(app);
      await openAgents(page);
      await expect(effortOf(page, "Codex")).toBeVisible();
      await expect(effortOf(page, "Claude Code")).toBeVisible();
      await addAccount(page, WORK_ACCOUNT, { amongAgents: true });
      await closeSettings(page);

      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await expect(accountShown(page, TERMINAL_ACCOUNT)).toBeVisible();
      await choose(page, "Agent", /^Codex/u);
      await expect(accountShown(page, TERMINAL_ACCOUNT)).toHaveCount(0);

      await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake codex did: Fix the login");
      await expect(page.getByRole("banner").getByText("Codex")).toBeVisible();
      await expect(accountShown(page, TERMINAL_ACCOUNT)).toHaveCount(0);
    },
    {
      env: {
        ...claude.env,
        PATH: [fakeCodex(), claude.env.PATH ?? ""].join(":"),
      },
    },
  );
});

test("a Codex that starts without its hooks says No status, is asked about before the app quits, and Settings tells how to sign in", async () => {
  const root = repository();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await choose(page, "Agent", /^Codex/u);
      await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake codex did: Fix the login");
      await expect(page.getByText("No status")).toBeVisible();

      await askToQuit(app);
      const dialog = quitDialog(page);
      await expect(dialog).toContainText("1 agent may be working?");
      await dialog.getByRole("button", { name: "Keep working" }).click();

      await page.goto(`${APP_URL}settings/agents`);
      const accounts = accountsOf(page, "Codex");
      await expect(accounts).toContainText("Signed out");
      await expect(
        accounts.getByRole("button", { name: "Sign in again" }),
      ).toBeVisible();
      await expect(page.getByText("codex login")).toHaveCount(0);
      await scanBothThemes(page);
    },
    {
      env: bothAgents({ FAKE_CODEX_NO_TRUST: "1", FAKE_CODEX_SIGNED_OUT: "1" }),
    },
  );
});

test("Codex titles its own session, waits for the answer to a question, reaches Verdikt with the command, and says a reply that failed", async () => {
  const root = repository();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await choose(page, "Agent", /^Codex/u);
      await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake codex did: Fix the login");
      await expect(
        page.getByRole("banner").getByText("Login crash on Safari").first(),
      ).toBeVisible();

      await saysInTerminal(page, "question");
      await expectTerminalText(page, "Which login?");
      await expect(headerGlyph(page)).toHaveAccessibleName("Needs input");
      await saysInTerminal(page, "the web one");
      await expect(
        page
          .getByRole("banner")
          .getByRole("img", { name: "Needs input", exact: true }),
      ).toHaveCount(0);

      await saysInTerminal(page, "!verdikt task list");
      await expectTerminalText(page, "Login crash on Safari");

      await saysInTerminal(page, "fail");
      await expectTerminalText(page, "the model refused");
      await expect(headerGlyph(page)).toHaveAccessibleName("Failed");
    },
    { env: bothAgents({ FAKE_CODEX_PRINTED: "Login crash on Safari" }) },
  );
});

test("Grok says when it waits for an answer while another of its tools ends, and goes back to its conversation once the app reopens", async () => {
  const root = repository();
  const home = prepareTestHome();
  const userData = test.info().outputPath("user-data");
  const claude = fakeClaude();
  const env = { ...claude, PATH: [fakeGrok(), claude.PATH ?? ""].join(":") };
  const { taskId, sessionId } = await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await choose(page, "Agent", /^Grok/u);
      await choose(page, "Model", /^Grok 4\.7/u);
      const started = await submitSession(page, "Fix the login");
      await expectTerminalText(page, "fake grok did: Fix the login");
      expect(grokRuns()[0]?.config).toContain('"default":"grok-4.7"');

      await saysInTerminal(page, "ask");
      await expectTerminalText(page, "Allow Grok to run rm -rf dist?");
      await expect(headerGlyph(page)).toHaveAccessibleName("Needs input");
      return started;
    },
    { env, home },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await page.goto(`${APP_URL}tasks/${taskId}/sessions/${sessionId}`);
      await resumeButton(page).click();
      await expect.poll(() => grokRuns().length).toBe(2);
      const [first, second] = grokRuns();
      expect(second?.args.slice(0, 2)).toEqual([
        "--resume",
        first?.conversation,
      ]);
    },
    { env, home },
  );
});

test("the prompt lists the skills of the agent chosen, calls them with its own sign, and the program gets the call", async () => {
  const root = repository();
  writeSkill(root, ".agents/skills/tidy", "Tidies the code.");
  writeSkill(root, ".claude/skills/bake", "Bakes the build.");
  commitAll(root, "add the skills");
  const claude = fakeClaude();
  const env = {
    ...claude,
    PATH: [fakeCodex(), fakeGrok(), claude.PATH ?? ""].join(":"),
  };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const list = page.getByRole("listbox", { name: "Skills" });
      const offered = list.getByRole("option").locator(".font-mono");
      await openNewTask(app, page);
      await addGitRepository(app, page, root);
      await prompt(page).pressSequentially("/");
      await expect(offered).toHaveText(["/bake"]);
      await prompt(page).fill("");

      await choose(page, "Agent", /^Codex/u);
      await prompt(page).pressSequentially("/");
      await expect(offered).toHaveText(["$tidy"]);
      await expect(list).toContainText("This repository .agents/skills/");
      await page.keyboard.press("Enter");
      await expect(prompt(page)).toHaveValue("$tidy ");
      await submitSession(page, "$tidy now");
      await expectTerminalText(page, "fake codex did: $tidy now");
      expect(codexRuns()[0]?.args).toContain("$tidy now");

      await openNewTask(app, page);
      await choose(page, "Agent", /^Grok/u);
      await prompt(page).pressSequentially("/");
      await expect(offered).toHaveText(["/bake"]);
      await expect(list).toContainText("This repository .claude/skills/");
      await page.keyboard.press("Enter");
      await expect(prompt(page)).toHaveValue("/bake ");
      await submitSession(page, "/bake now");
      await expectTerminalText(page, "fake grok did: /bake now");
      expect(grokRuns()[0]?.args).toContain("/bake now");
    },
    { env },
  );
});
