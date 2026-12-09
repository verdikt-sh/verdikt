import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { goBackTo } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { documentHeader, taskDocumentRow } from "./reader-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  sessionRow,
  sessionTerminal,
} from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const ARGUMENT = "add a button";
const MARKER = "<verdikt-step-done/>";

const DEMO = `description: Research, implement, then review
steps:
  - skill: research
    model: haiku
    then: goes-on
  - skill: implement
    model: sonnet
  - skill: review
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithDemoFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  for (const skill of ["research", "implement", "review"]) {
    const folder = join(platform.root, ".claude", "skills", skill);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), `Do the ${skill}.\n`);
  }
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "demo.yaml"), DEMO);
  return platform;
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow" });
}

async function bottomOf(bar: Locator): Promise<number> {
  const box = await bar.boundingBox();
  if (box === null) throw new Error("The bar is not on screen");
  return box.y + box.height;
}

async function focusTerminal(page: Page): Promise<void> {
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
}

async function endStepWithMarker(page: Page, reply: string): Promise<void> {
  const fields = { last_assistant_message: `${reply}\n\n${MARKER}` };
  await page.keyboard.type(`hook Stop ${JSON.stringify(fields)}`);
  await page.keyboard.press("Enter");
}

test("a flow token starts its task named after the argument and its first step's session titled by its skill, goes on at the step-done marker in a new session with a fresh conversation, waits for Next step, and reads Done on its last step", async () => {
  const platform = repoWithDemoFlow();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const { taskId, sessionId } = await submitSession(
      page,
      `/demo ${ARGUMENT}`,
    );
    const firstUrl = page.url();
    await expectTerminalText(page, "fake claude");
    await comeBackToTheApp(page);

    const first = await nextClaudeStart(0);
    expect(first.args[0]).toBe("--session-id");
    expect(argumentAfter(first.args, "--model")).toBe("haiku");
    expect(first.args.slice(-2)).toEqual(["--", `/research ${ARGUMENT}`]);
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", { name: ARGUMENT, exact: true }),
    ).toBeVisible();
    await expect(flowStrip(page)).toContainText("/demo");
    await expect(flowStrip(page)).toContainText("Step 1 of 3");
    await expect(flowStrip(page)).toContainText("Goes on by itself");
    await expect(
      flowStrip(page).getByRole("button", { name: "Next step: /implement" }),
    ).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await focusTerminal(page);
    await typeHook(page, "Stop", { last_assistant_message: "Which file?" });
    await expect(flowStrip(page)).toContainText("Step 1 of 3");
    expect(claudeStarts()).toHaveLength(1);

    await endStepWithMarker(page, "The research is written.");
    const second = await nextClaudeStart(1);
    expect(second.args[0]).toBe("--session-id");
    expect(second.args[1]).not.toBe(argumentAfter(first.args, "--session-id"));
    expect(second.args).not.toContain("--resume");
    expect(argumentAfter(second.args, "--model")).toBe("sonnet");
    expect(second.args.slice(-2)).toEqual(["--", `/implement ${ARGUMENT}`]);
    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/sessions/(?!${sessionId})[\\w-]+$`, "u"),
    );
    const secondUrl = page.url();
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    await expect(sessionRow(page, `/research ${ARGUMENT}`)).toBeVisible();
    await expect(sessionRow(page, `/implement ${ARGUMENT}`)).toBeVisible();
    await expect(flowStrip(page)).not.toContainText("Goes on by itself");

    await goBackTo(page, firstUrl);
    await expect(flowStrip(page)).toContainText("Step 1 of 3");
    await expect(
      flowStrip(page).getByRole("button", { name: /Next step/u }),
    ).toHaveCount(0);
    await flowStrip(page)
      .getByRole("link", { name: "Open step 2: /implement" })
      .click();
    await expect(page).toHaveURL(secondUrl);
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    expect(claudeStarts()).toHaveLength(2);

    await focusTerminal(page);
    await typeHook(page, "Stop", {
      last_assistant_message: `The code is written.\n\n${MARKER}`,
    });
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    expect(claudeStarts()).toHaveLength(2);

    await flowStrip(page)
      .getByRole("button", { name: "Next step: /review" })
      .click();
    const third = await nextClaudeStart(2);
    expect(third.args[0]).toBe("--session-id");
    expect(third.args[1]).not.toBe(second.args[1]);
    expect(third.args.slice(-2)).toEqual(["--", `/review ${ARGUMENT}`]);
    await expect(page).not.toHaveURL(secondUrl);
    await expect(flowStrip(page)).toContainText("Done");
    await expect(flowStrip(page).getByRole("button")).toHaveCount(0);
  });
});

test("the line under the flow strip and the line under the open document's header meet at the same height", async () => {
  const platform = repoWithDemoFlow();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await submitSession(page, `/demo ${ARGUMENT}`);
    await expectTerminalText(page, "fake claude");
    await expect(flowStrip(page)).toContainText("Step 1 of 3");

    await taskDocumentRow(page, "task.md").getByRole("link").click();
    await expect(documentHeader(page)).toBeVisible();

    expect(await bottomOf(documentHeader(page))).toBe(
      await bottomOf(flowStrip(page)),
    );
  });
});
