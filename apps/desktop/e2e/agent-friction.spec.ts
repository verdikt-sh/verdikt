import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { FAKE_CLAUDE_VERSION } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { nextClaudeStart } from "./session-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const PROMPT = "Fix the login";
const SENTENCE = "pnpm test:one ignores the file filter";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function frictionsIn(userData: string): unknown[] {
  try {
    return readFileSync(join(userData, "frictions.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as unknown);
  } catch {
    return [];
  }
}

function pluginDirsOf(args: readonly string[]): string[] {
  return args.flatMap((arg, index) =>
    arg === "--plugin-dir" ? [args[index + 1] ?? ""] : [],
  );
}

test("an agent reports a friction with the verdikt command, and the device keeps it with its task, session and repository", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const { taskId } = await submitSession(page, PROMPT);
    await expectTerminalText(page, "fake claude");
    const start = await nextClaudeStart(0);
    expect(pluginDirsOf(start.args)).toEqual([join(userData, "agent-plugin")]);

    await focusTerminal(page);
    await page.keyboard.type(
      `shell "$VERDIKT_COMMAND" friction "  ${SENTENCE}  "`,
    );
    await page.keyboard.press("Enter");

    await expectTerminalText(page, "Friction reported.");
    await expectTerminalText(page, "shell-exit:0");
    await expect
      .poll(() => frictionsIn(userData))
      .toEqual([
        {
          v: 1,
          value: expect.objectContaining({
            sentence: SENTENCE,
            taskId,
            sessionId: expect.any(String),
            orgId: null,
            repo: { name: "platform", remote: null },
            model: expect.any(String),
            claudeCodeVersion: FAKE_CLAUDE_VERSION,
          }),
        },
      ]);
  });
});

test("the verdikt command refuses an empty friction with a clear message, and the device keeps nothing", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, PROMPT);
    await expectTerminalText(page, "fake claude");

    await focusTerminal(page);
    await page.keyboard.type('shell "$VERDIKT_COMMAND" friction ""');
    await page.keyboard.press("Enter");

    await expectTerminalText(page, "Write the friction in one sentence.");
    await expectTerminalText(page, "shell-exit:1");
    expect(frictionsIn(userData)).toEqual([]);
  });
});
