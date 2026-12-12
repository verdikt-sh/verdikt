import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import { removeScratch } from "./new-task-screen.js";
import type { ScriptRepo } from "./script-tasks.js";
import { startHookedSession } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const SKILL = "skills/report-verdikt-issue/SKILL.md";

const REPO_SKILL = fileURLToPath(
  new URL(
    "../../../.claude/skills/report-verdikt-issue/SKILL.md",
    import.meta.url,
  ),
);

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  removeScratch();
});

async function typeCommand(page: Page, command: string): Promise<void> {
  await focusTerminal(page);
  await page.keyboard.type(`shell ${command}`);
  await page.keyboard.press("Enter");
}

test("a session gets the skill that reports an issue, the one of this repository", async () => {
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, "Fix the login"));

    expect(readFileSync(join(userData, "agent-plugin", SKILL), "utf8")).toBe(
      readFileSync(REPO_SKILL, "utf8"),
    );
  });
});

test("an agent reads the scrubbed diagnostics of its session with the verdikt command", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, "Zanzibar lighthouse"));

    await typeCommand(
      page,
      '"$VERDIKT_COMMAND" diagnostics > d.txt && echo said-$(grep -c "Recent actions" d.txt)-$(grep -c Zanzibar d.txt)',
    );
    await expectTerminalText(page, "said-1-0");
  });
});

test("the verdikt command refuses diagnostics to a stranger to the session", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    scratch.push(await startHookedSession(app, page, "Fix the login"));

    await typeCommand(
      page,
      `VERDIKT_HOOK_TOKEN=stranger "$VERDIKT_COMMAND" diagnostics`,
    );
    await expectTerminalText(page, "shell-exit:1");
  });
});
