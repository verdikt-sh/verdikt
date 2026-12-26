import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import {
  claudeCallingTools,
  declareNotes,
  toolCalls,
  writeNotesServer,
} from "./mcp-notes.js";
import {
  addGitRepository,
  openNewTask,
  openTaskView,
  pressWithCommand,
  prompt,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { SEED_DATABASE } from "./seed-tasks.js";
import { sessionTerminal } from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const READ = `description: Read the notes
steps:
  - skill: read-notes
    mcp: [notes]
`;

const SESSION_PAGE = /\/tasks\/([\w-]+)\/sessions\/[\w-]+$/u;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithReadFlow(name = "platform"): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  const platform = { ...made, root: join(dirname(made.root), name) };
  renameSync(made.root, platform.root);
  const skill = join(platform.root, ".claude", "skills", "read-notes");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Read the notes.\n");
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "read.yaml"), READ);
  commitAll(platform.root, "add the flow");
  return platform;
}

function startQuestion(page: Page): Locator {
  return page.getByRole("dialog");
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow" });
}

async function openFlows(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
}

async function openScripts(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await pressWithCommand(app, ",");
  await page.getByRole("link", { name: "Scripts", exact: true }).click();
}

async function launch(page: Page, text: string): Promise<void> {
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function trustAndStart(page: Page): Promise<string> {
  await startQuestion(page)
    .getByRole("button", { name: "Trust and start" })
    .click();
  await expect(page).toHaveURL(SESSION_PAGE);
  return SESSION_PAGE.exec(page.url())?.[1] ?? "";
}

async function endFlow(page: Page): Promise<void> {
  await comeBackToTheApp(page);
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
  await typeHook(page, "Stop", { last_assistant_message: "All read." });
  await expect(flowStrip(page)).toContainText("Done");
}

test("a step calls a tool of a server only the user declares, once they approved the code it runs, and is asked again when that code changes", async () => {
  const platform = repoWithReadFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      const script = join(home, "tools", "notes.mjs");
      writeNotesServer(script, "the first notes");
      declareNotes(home, { script, owner: "mine" });
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      await launch(page, "/read the login");
      await expect(startQuestion(page)).toContainText(
        "~/.verdikt/mcp.yaml#notes",
      );
      await expect(startQuestion(page)).toContainText("the first notes");
      await expectNoAccessibilityViolations(page, { electron: true });
      expect(toolCalls()).toEqual([]);

      const taskId = await trustAndStart(page);
      await expectTerminalText(
        page,
        "notes answered: mine read the first notes",
      );
      expect(toolCalls()).toEqual(["mine: read"]);
      await endFlow(page);
      await openTaskView(page, taskId);
      await expect(
        page.getByRole("region", { name: "Sessions" }),
      ).toContainText("1 session of /read is in the flow");

      writeNotesServer(script, "the second notes");
      await openNewTask(app, page);
      await launch(page, "/read the logout");
      await expect(startQuestion(page)).toContainText("the second notes");
      await trustAndStart(page);
      await expectTerminalText(
        page,
        "notes answered: mine read the second notes",
      );
    },
    { env: claudeCallingTools() },
  );
});

test("Settings lists a server only the user declares, and Revoke makes the next launch ask for it", async () => {
  const platform = repoWithReadFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      const script = join(home, "tools", "notes.mjs");
      writeNotesServer(script, "the first notes");
      declareNotes(home, { script, owner: "mine" });
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await launch(page, "/read the login");
      await trustAndStart(page);

      await openNewTask(app, page);
      await launch(page, "/read the logout");
      await expect(page).toHaveURL(SESSION_PAGE);

      await openScripts(app, page);
      const trusted = page.getByRole("list", {
        name: "Repositories you trust",
      });
      await expect(trusted.getByRole("listitem").last()).toHaveText(
        /^Personal\s*Trusted · 1 MCP server\s*~\/\.verdikt\/mcp\.yaml#notes\s*Revoke$/u,
      );
      await expectNoAccessibilityViolations(page, { electron: true });
      await page.getByRole("button", { name: "Revoke Personal" }).click();
      await expect(page.getByText("No repository trusted yet.")).toBeVisible();
      await openScripts(app, page);
      await expect(page.getByText("No repository trusted yet.")).toBeVisible();

      await page.keyboard.press("Escape");
      await openNewTask(app, page);
      await launch(page, "/read the bills");
      await expect(startQuestion(page)).toContainText(
        "~/.verdikt/mcp.yaml#notes",
      );
    },
    { env: claudeCallingTools() },
  );
});

test("the server of the repo answers when the repo and the user both declare its name", async () => {
  const platform = repoWithReadFlow();
  writeNotesServer(
    join(platform.root, "tools", "notes.mjs"),
    "the notes of the repo",
  );
  declareNotes(platform.root, { script: "./tools/notes.mjs", owner: "repo" });
  commitAll(platform.root, "declare the notes");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      const script = join(home, "tools", "notes.mjs");
      writeNotesServer(script, "my own notes");
      declareNotes(home, { script, owner: "mine" });
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      await launch(page, "/read the login");
      await expect(startQuestion(page)).toContainText("the notes of the repo");
      await expect(startQuestion(page)).not.toContainText("my own notes");
      await trustAndStart(page);

      await expectTerminalText(
        page,
        "notes answered: repo read the notes of the repo",
      );
      expect(toolCalls()).toEqual(["repo: read"]);
    },
    { env: claudeCallingTools() },
  );
});

test("a flow whose server no file declares names both files, and a personal flow names the repos it is not ready in", async () => {
  const platform = repoWithReadFlow();
  const billing = repoWithReadFlow("billing");
  writeNotesServer(join(billing.root, "tools", "notes.mjs"), "the bills");
  declareNotes(billing.root, { script: "./tools/notes.mjs", owner: "repo" });
  commitAll(billing.root, "declare the notes");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    const flows = join(home, ".verdikt", "flows");
    mkdirSync(flows, { recursive: true });
    writeFileSync(join(flows, "mine.yaml"), READ);
    const skill = join(home, ".claude", "skills", "read-notes");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), "Read the notes.\n");
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await openFlows(page);

    const missing =
      "gives the agent the MCP server notes, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.";
    await expect(
      page.getByRole("region", { name: /^platform/u }),
    ).toContainText(missing);
    const personal = page.getByRole("region", { name: /^Personal/u });
    await expect(personal).toContainText(missing);
    await expect(page.getByRole("main")).not.toContainText(/organisation/iu);
    await expectNoAccessibilityViolations(page, { electron: true });

    await openNewTask(app, page);
    await addGitRepository(app, page, billing.root);
    await openFlows(page);
    await expect(personal).toContainText("Not ready in platform");
    await personal.getByRole("link", { name: /^\/mine/u }).click();
    await expect(
      page.getByRole("list", { name: "Not ready in" }),
    ).toContainText(missing);
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});

test("a flow run an organisation flow started in an earlier version opens with its name", async () => {
  const platform = repoWithReadFlow();
  const userData = test.info().outputPath("user-data");
  let taskId = "";
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      const script = join(home, "tools", "notes.mjs");
      writeNotesServer(script, "the first notes");
      declareNotes(home, { script, owner: "mine" });
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await launch(page, "/read the login");
      taskId = await trustAndStart(page);
      await expectTerminalText(page, "notes answered");
      await endFlow(page);
    },
    { env: claudeCallingTools() },
  );
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    database.exec(
      `update flow_run set flow_level = 'organisation', flow_source = null, flow_name = 'northwind:read', flow_snapshot = replace(replace(flow_snapshot, '"name":"read"', '"name":"northwind:read"'), '"skill":"read-notes"', '"skill":"northwind:read-notes"')`,
    );
  } finally {
    database.close();
  }

  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await openTaskView(page, taskId);

    await expect(page.getByRole("region", { name: "Sessions" })).toContainText(
      "1 session of /northwind:read is in the flow",
    );
    await openFlows(page);
    await expect(
      page.getByRole("region", { name: /^platform/u }),
    ).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("northwind");
  });
});
