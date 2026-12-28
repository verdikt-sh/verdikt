import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { fakeClaudeState } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pressWithCommand,
  prompt,
  submitSession,
} from "./new-task-screen.js";
import {
  repoWithLaunch,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  sessionRow,
  worktreeOf,
} from "./session-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const FIRST_PROMPT = "Fix the login";
const SECOND_PROMPT = "Add a test for the expiry";
const OTHER_PROMPT = "Dark mode";
const SLUG = "fix-the-login";
const SESSION_URL = /\/tasks\/([0-9a-f-]{36})\/sessions\/([0-9a-f-]{36})$/u;
const NEW_SESSION_URL = /\/tasks\/[0-9a-f-]{36}\/new-session$/u;
const SETTINGS_URL = /\/settings\/[a-z-]+$/u;
const ON_NOTE = "Runs in the task's worktree, next to its other sessions.";
const OFF_NOTE =
  "This task is off. Launching turns it back on: launch, then the agent.";

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  hardKill(leftovers.splice(0));
});

function keep(made: ScriptRepo): ScriptRepo {
  scratch.push(made);
  return made;
}

function withSkill(made: ScriptRepo): ScriptRepo {
  const folder = join(made.root, ".claude", "skills", "review");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "SKILL.md"),
    "---\nname: review-branch\ndescription: Review a branch.\n---\n",
  );
  return made;
}

function journalNames(): string[] {
  return readFileSync(fakeClaudeState(), "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => String(Reflect.get(Object(JSON.parse(line)), "name")));
}

function newSessionHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "New session" }).first();
}

function taskRow(page: Page, title: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: title, exact: true });
}

function sessionsSection(page: Page): Locator {
  return page.getByRole("region", { name: "Sessions" });
}

async function startTask(
  app: ElectronApplication,
  page: Page,
  {
    platform,
    text,
    trusting = false,
  }: { platform: ScriptRepo; text: string; trusting?: boolean },
): Promise<{ taskId: string; sessionId: string }> {
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  return submitSession(page, text, { trusting });
}

async function openTaskView(page: Page, title: string): Promise<void> {
  await taskRow(page, title).click();
  const openTask = page.getByTitle(`Open the task: ${title}`, {
    exact: true,
  });
  await expect(async () => {
    if (await sessionsSection(page).isVisible()) return;
    await openTask.click({ timeout: 1000 });
    await expect(sessionsSection(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

async function newSessionFromTaskView(page: Page, title: string) {
  await openTaskView(page, title);
  await sessionsSection(page)
    .getByRole("link", { name: "New session" })
    .click();
  await expect(page).toHaveURL(NEW_SESSION_URL);
  await expect(newSessionHeading(page)).toBeVisible();
}

test("New session from the sidebar starts a second claude in the same worktree, with a conversation of its own, and / offers the repo's skills", async () => {
  const platform = keep(withSkill(repoWithoutLaunch()));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const first = await startTask(app, page, {
      platform,
      text: FIRST_PROMPT,
    });
    await expectTerminalText(page, "fake claude");
    const firstStart = await nextClaudeStart(0);

    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: "New session" })
      .click();

    await expect(page).toHaveURL(NEW_SESSION_URL);
    await expect(newSessionHeading(page)).toBeVisible();
    await expect(page.getByText(`in ${FIRST_PROMPT}`)).toBeVisible();
    await expect(page.getByText(ON_NOTE)).toBeVisible();
    await expect(prompt(page)).toHaveAttribute(
      "placeholder",
      "What should this session do?",
    );
    await prompt(page).fill("/rev");
    await expect(
      page.getByRole("listbox", { name: "Skills" }).getByRole("option"),
    ).toHaveText([/review-branch/u]);
    await page.keyboard.press("Escape");

    const second = await submitSession(page, SECOND_PROMPT);

    expect(second.taskId).toBe(first.taskId);
    expect(second.sessionId).not.toBe(first.sessionId);
    await expectTerminalText(page, "fake claude");
    const secondStart = await nextClaudeStart(1);
    expect(secondStart.args[0]).toBe("--session-id");
    expect(argumentAfter(secondStart.args, "--session-id")).not.toBe(
      argumentAfter(firstStart.args, "--session-id"),
    );
    expect(secondStart.args.slice(-2)).toEqual(["--", SECOND_PROMPT]);
    const worktree = await worktreeOf(app, SLUG);
    expect(firstStart.cwd).toBe(worktree);
    expect(secondStart.cwd).toBe(worktree);
    await expect(sessionRow(page, SECOND_PROMPT)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(sessionRow(page, FIRST_PROMPT)).toBeVisible();

    await newSessionFromTaskView(page, FIRST_PROMPT);
    expect(claudeStarts()).toHaveLength(2);
  });
});

test("New session with a flow token starts the flow's first step in the task's worktree, titled by that step", async () => {
  const platform = keep(withSkill(repoWithoutLaunch()));
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(
    join(flows, "check.yaml"),
    "steps:\n  - skill: review-branch\n    model: sonnet\n",
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const first = await startTask(app, page, {
      platform,
      text: FIRST_PROMPT,
    });
    await expectTerminalText(page, "fake claude");
    await nextClaudeStart(0);

    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: "New session" })
      .click();
    await expect(newSessionHeading(page)).toBeVisible();
    const second = await submitSession(page, "/check the expiry");

    expect(second.taskId).toBe(first.taskId);
    await expectTerminalText(page, "fake claude");
    const secondStart = await nextClaudeStart(1);
    expect(secondStart.args[0]).toBe("--session-id");
    expect(argumentAfter(secondStart.args, "--model")).toBe("sonnet");
    expect(secondStart.args.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:review-branch the expiry",
    ]);
    expect(secondStart.cwd).toBe(await worktreeOf(app, SLUG));
    await expect(
      sessionRow(page, "/review-branch the expiry", 3),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Flow" })).toContainText(
      "/check",
    );
  });
});

test("a draft typed halfway in New session comes back after a detour through Settings, and another task's draft is its own", async () => {
  const platform = keep(repoWithoutLaunch());
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startTask(app, page, { platform, text: FIRST_PROMPT });
    await openNewTask(app, page);
    await submitSession(page, OTHER_PROMPT);
    await newSessionFromTaskView(page, FIRST_PROMPT);
    await prompt(page).fill("Add a test for");

    await pressWithCommand(app, ",");
    await expect(page).toHaveURL(SETTINGS_URL);
    await expect(
      page.getByRole("navigation", { name: "Settings" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("navigation", { name: "Settings" }),
    ).toHaveCount(0);

    await newSessionFromTaskView(page, OTHER_PROMPT);
    await expect(prompt(page)).toHaveValue("");
    await newSessionFromTaskView(page, FIRST_PROMPT);
    await expect(prompt(page)).toHaveValue("Add a test for");
  });
});

test("New session on a task that is off says it turns it back on, then runs launch before its claude starts", async () => {
  const platform = keep(
    repoWithLaunch(
      `#!/bin/sh\necho '{"name":"launch"}' >> '${fakeClaudeState()}'\n`,
    ),
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startTask(app, page, {
      platform,
      text: FIRST_PROMPT,
      trusting: true,
    });
    await expectTerminalText(page, "fake claude");
    await nextClaudeStart(0);
    const claude = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
    leftovers.push(...claude);
    await openTaskView(page, FIRST_PROMPT);
    await page.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect.poll(() => alive(claude)).toEqual([]);
    await expect(
      sessionsSection(page).getByText("A new session turns the task back on."),
    ).toBeVisible();

    await sessionsSection(page)
      .getByRole("link", { name: "New session" })
      .click();
    await expect(page.getByText(OFF_NOTE)).toBeVisible();
    await submitSession(page, SECOND_PROMPT);

    await expect(page).toHaveURL(SESSION_URL);
    await expectTerminalText(page, "fake claude");
    const second = await nextClaudeStart(1);
    expect(second.args.slice(-2)).toEqual(["--", SECOND_PROMPT]);
    expect(journalNames().filter((name) => name !== "pty")).toEqual([
      "launch",
      "argv",
      "launch",
      "argv",
    ]);
  });
});
