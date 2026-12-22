import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { claudeSettings } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
} from "./session-screen.js";
import { typeWorkflowEnd, typeWorkflowStart } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const ARGUMENT = "add a button";
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };

const SHIP_DEEP = `description: Ship deeply, then announce it
steps:
  - workflow: ship-deep
    id: deep
  - skill: announce
    args: \${{ steps.deep.outputs.result }}
`;

const WORKFLOW = `export const meta = { name: "ship-deep" };
`;

const ON_CODEX = `description: Ship deeply with Codex
steps:
  - workflow: ship-deep
    agent: codex
`;

const SESSION_URL = /\/tasks\/[\w-]+\/sessions\/[\w-]+$/u;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithShipDeep(): ScriptRepo {
  const platform = repoWithoutLaunch();
  const announce = join(platform.root, ".claude", "skills", "announce");
  mkdirSync(announce, { recursive: true });
  writeFileSync(join(announce, "SKILL.md"), "Announce what shipped.\n");
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "ship-deep.yaml"), SHIP_DEEP);
  writeFileSync(join(flows, "ship-deep.js"), WORKFLOW);
  commitAll(platform.root, "add the flow and its workflow");
  return platform;
}

function startQuestion(page: Page): Locator {
  return page.getByRole("dialog");
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow" });
}

function heldStep(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: "Step 1 failed" });
}

async function launchShipDeep(page: Page): Promise<void> {
  await prompt(page).fill(`/ship-deep ${ARGUMENT}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(startQuestion(page)).toContainText(
    "Run the script of this flow?",
  );
  await expect(startQuestion(page)).toContainText("ship-deep.js");
  await startQuestion(page)
    .getByRole("button", { name: "Trust and start" })
    .click();
  await expect(page).toHaveURL(SESSION_URL);
  await expectTerminalText(page, "fake claude");
}

test("a workflow: step asks about its .js at Start, runs it in a session allowed the Workflow tool, unfolds into its phases in the sidebar and the session, and hands its result to the next step", async () => {
  const platform = repoWithShipDeep();
  scratch.push(platform);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await launchShipDeep(page);

      const first = await nextClaudeStart(0);
      expect(claudeSettings(first.args)).toMatchObject({
        permissions: { allow: expect.arrayContaining(["Workflow"]) },
      });
      expect(first.args.at(-1)).toContain("Call the Workflow tool once");

      await focusTerminal(page);
      await typeWorkflowStart(page, {
        runId: "wf_1",
        phases: "Explore:2,Verify:1",
      });
      const step = tasksTree(page).getByRole("treeitem", {
        level: 3,
        name: /deep · workflow ship-deep/u,
      });
      await expect(step).toHaveAttribute("aria-expanded", "true");
      await expect(
        tasksTree(page).getByRole("treeitem", {
          level: 4,
          name: /^Explore · 2 agents/u,
        }),
      ).toBeVisible();
      const verify = tasksTree(page).getByRole("treeitem", {
        level: 4,
        name: /^Verify · 1 agent/u,
      });
      await expect(verify).toBeVisible();

      await verify.getByRole("link").click();
      await expect(page).toHaveURL(/\?phase=1$/u);
      await expect(flowStrip(page)).toContainText("› Verify");
      await expect(flowStrip(page)).toContainText("phase 2 of 2");
      await expect(
        page
          .getByRole("region", { name: "Phase agents" })
          .getByRole("listitem", { name: "Verify 1, running" }),
      ).toBeVisible();
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }

      await focusTerminal(page);
      await typeWorkflowEnd(page, { runId: "wf_1", result: "shipped" });
      const announce = await nextClaudeStart(1);
      expect(announce.args.at(-1)).toContain(
        '<output step="deep" key="result">\nshipped\n</output>',
      );
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a workflow that returns no result fails its step, and Retry resumes it in the same conversation", async () => {
  const platform = repoWithShipDeep();
  scratch.push(platform);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await launchShipDeep(page);
      const first = await nextClaudeStart(0);
      const conversation = argumentAfter(first.args, "--session-id");

      await focusTerminal(page);
      await typeWorkflowStart(page, { runId: "wf_2", phases: "Explore:1" });
      await typeWorkflowEnd(page, { runId: "wf_2", result: null });
      await expect(heldStep(page)).toBeVisible();
      expect(claudeStarts()).toHaveLength(1);

      await heldStep(page).getByRole("button", { name: "Retry" }).click();
      const retried = await nextClaudeStart(1);
      expect(argumentAfter(retried.args, "--resume")).toBe(conversation);
      expect(retried.args).not.toContain("--session-id");
      expect(retried.args.at(-1)).toContain('resumeFromRunId "wf_2"');
    },
    KEEPS_A_CONVERSATION,
  );
});

test("a flow whose workflow: step runs on Codex is listed in Flows with its problem and no New task", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const flows = join(await homeOf(app), ".verdikt", "flows");
    mkdirSync(flows, { recursive: true });
    writeFileSync(join(flows, "on-codex.yaml"), ON_CODEX);
    writeFileSync(join(flows, "ship-deep.js"), WORKFLOW);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    const onCodex = page
      .getByRole("region", { name: /^Personal/u })
      .getByRole("listitem")
      .filter({ has: page.getByRole("link", { name: /^\/on-codex/u }) });
    await expect(onCodex).toContainText(
      "runs the workflow ship-deep, but Codex can't run a workflow; only Claude does.",
    );
    await expect(onCodex.getByRole("link", { name: "New task" })).toHaveCount(
      0,
    );
  });
});
