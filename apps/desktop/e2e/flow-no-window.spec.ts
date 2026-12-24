import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { MACOS_TAG, withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  claudeStarts,
  nextClaudeStart,
  sessionTerminal,
} from "./session-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const PAST_GRACE_MS = 12_000;
const ARGUMENT = "add a button";
const FLOW = `steps:
  - skill: research
    then: goes-on
  - skill: implement
`;

const scratch: ScriptRepo[] = [];

test.describe.configure({ timeout: 90_000 });

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  for (const skill of ["research", "implement"]) {
    const folder = join(platform.root, ".claude", "skills", skill);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), `Do the ${skill}.\n`);
  }
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "demo.yaml"), FLOW);
  return platform;
}

test(
  "a flow step goes on with every window closed, and the window opened again shows the same claude",
  { tag: MACOS_TAG },
  async () => {
    test.skip(process.platform !== "darwin", "only macOS keeps the app");
    const platform = repoWithFlow();
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const { sessionId } = await submitSession(page, `/demo ${ARGUMENT}`);
      await expectTerminalText(page, "fake claude");
      await nextClaudeStart(0);

      const closed = page.waitForEvent("close");
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.close();
      });
      await closed;
      await new Promise((resolve) => {
        setTimeout(resolve, PAST_GRACE_MS);
      });
      const opened = app.waitForEvent("window");
      await app.evaluate(({ app: electron }) => {
        electron.emit("activate");
      });
      const again = await opened;
      await again
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 3, name: `/research ${ARGUMENT}` })
        .click();
      await expect(again).toHaveURL(new RegExp(`/sessions/${sessionId}$`, "u"));

      await expectTerminalText(again, "fake claude");
      expect(claudeStarts()).toHaveLength(1);
      await sessionTerminal(again).locator(".xterm-helper-textarea").focus();
      const reply = "Written.\n\n<verdikt-step-done/>";
      await again.keyboard.type(
        `hook Stop ${JSON.stringify({ last_assistant_message: reply })}`,
      );
      await again.keyboard.press("Enter");
      const second = await nextClaudeStart(1);
      expect(second.args.slice(-2)).toEqual([
        "--",
        `/verdikt-flow:implement ${ARGUMENT}`,
      ]);
    });
  },
);
