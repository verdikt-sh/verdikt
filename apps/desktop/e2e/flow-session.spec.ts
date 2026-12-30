import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { goBackTo } from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { fakeGrok, grokRuns } from "./fake-grok.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  chooseFlowsFrom,
  flowOption,
  openNewTask,
  openTaskView,
  pressNewTask,
  prompt,
  submitSession,
} from "./new-task-screen.js";
import {
  documentHeader,
  taskDocumentList,
  taskDocumentRow,
  taskPanel,
} from "./reader-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { insightsRow, reopenApp } from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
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
    id: write-code
    model: sonnet
  - skill: review
`;

const SCRIPT_DEMO = `description: Research, then check twice
steps:
  - skill: research
    then: goes-on
  - run: ./scripts/check.sh
  - run: ./scripts/verify.sh
    timeout: 1m
`;

const CHECK = `#!/bin/sh
read -r input
case "$input" in
  *'"arguments":"${ARGUMENT}"'*) echo "the input reached the check" ;;
esac
sleep 3
exit 0
`;

const VERIFY = `#!/bin/sh
echo "verifying $VERDIKT_INPUT_ARGUMENTS"
echo "2 checks failed" >&2
exit 1
`;

const CHECKED = `description: Check, then research
steps:
  - run: ./scripts/check.sh
  - skill: research
`;

const FIRST_CHECK = `#!/bin/sh
echo "the first check ran on $VERDIKT_INPUT_ARGUMENTS"
sleep 3
exit 0
`;

const PR_URL = "https://github.com/acme/platform/pull/7";

const PIPED = `description: Open a pull request, then review it
steps:
  - run: ./scripts/open-pr.sh
    id: open-pr
  - run: ./scripts/review-pr.sh
  - skill: research
`;

const OPEN_PR = `#!/bin/sh
"$VERDIKT_COMMAND" output pr_url=${PR_URL}
`;

const REVIEW_PR = `#!/bin/sh
read -r input
case "$input" in
  *'"open-pr":{"outputs":{"pr_url":"${PR_URL}"}}'*) echo "reviewing ${PR_URL}" ;;
esac
exit 1
`;

const LOOPED = `description: Build, then test until it passes
version: 2
steps:
  - run: ./scripts/build.sh
    id: build
    next:
      quick: test
      full: lint
  - run: ./scripts/lint.sh
    id: lint
  - run: ./scripts/test.sh
    id: test
    on_fail: { goto: build, max: 1 }
`;

const LONG_LOOPED = LOOPED.replaceAll(
  /(quick|id): test$/gmu,
  "$1: check-it-all",
);

const BUILD = `#!/bin/sh
echo "building"
"$VERDIKT_COMMAND" output outcome=quick
`;

const FAILING_TEST = `#!/bin/sh
echo "1 test failed" >&2
exit 1
`;

const ASKED = `description: Ask who reviews, then greet them once approved
version: 2
steps:
  - ask: Who reviews ${ARGUMENT}?
    id: ask
    fields:
      reviewer: { label: Reviewer, required: true }
  - run: ./scripts/greet.sh
    confirm: true
`;

const GREET = `#!/bin/sh
cat
echo
echo "ran" >> "$HOME/greets"
echo "greeted"
`;

const CHOSEN = `description: Build two ways, then keep one
version: 2
steps:
  - run: ./scripts/build-way.sh
    id: build
    foreach: |
      plain
      fancy
  - choose: \${{ steps.build.outputs }}
    id: pick
    ask: Which build goes on?
  - run: ./scripts/ship.sh
`;

const NOTIFIED = CHOSEN.replace(
  "    ask: Which build goes on?\n",
  "    ask: Which build goes on?\n    notify: ./scripts/answer.sh\n",
);

const BUILD_WAY = `#!/bin/sh
"$VERDIKT_COMMAND" output note=built
`;

const LONG_NAME = "a-file-of-the-build-with-a-name-longer-than-the-card.txt";

const LONG_NAMES = `${BUILD_WAY}echo built > "${LONG_NAME}"
echo built > "another-${LONG_NAME}"
echo built > "$VERDIKT_ARTIFACTS_DIR/${LONG_NAME}"
`;

const SHIP = `#!/bin/sh
cat
echo
echo "shipped"
`;

const ANSWER = `#!/bin/sh
"$VERDIKT_COMMAND" flow answer --ask "$VERDIKT_ASK_ID" --choice fancy --by "@bot"
`;

const NEEDY = `description: Check with a tool this machine lacks
requires: [verdikt-e2e-missing-tool]
steps:
  - run: ./scripts/check.sh
  - skill: research
`;

const TRIED = `description: Try each way from the same start, then keep one
version: 2
inputs:
  variants:
    type: list
    default: |
      careful
      terse
      quick
      wild
steps:
  - run: ./scripts/try-way.sh
    id: try
    foreach: \${{ inputs.variants }}
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which way goes on?
  - run: ./scripts/ship-way.sh
`;

function tryWayScript(seen: string): string {
  return `#!/bin/sh
printf '%s saw %s with [%s]\\n' "$VERDIKT_VARIANT" "$(cat notes.txt)" "$(ls variant-*.txt 2>/dev/null | tr '\\n' ' ')" >> '${seen}'
echo "$VERDIKT_VARIANT" > notes.txt
echo "$VERDIKT_VARIANT" > "variant-$VERDIKT_VARIANT.txt"
echo "how $VERDIKT_VARIANT went" > "$VERDIKT_ARTIFACTS_DIR/summary.md"
"$VERDIKT_COMMAND" output note=tried
`;
}

const SHIP_WAY = `#!/bin/sh
echo "notes: $(cat notes.txt)"
echo "files: $(ls variant-*.txt | tr '\\n' ' ')"
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithSkills(): ScriptRepo {
  const platform = repoWithoutLaunch();
  for (const skill of ["research", "implement", "review"]) {
    const folder = join(platform.root, ".claude", "skills", skill);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), `Do the ${skill}.\n`);
  }
  return platform;
}

function repoWithDemoFlow(): ScriptRepo {
  const platform = repoWithSkills();
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "demo.yaml"), DEMO);
  return platform;
}

function writePersonalScriptFlow(home: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "demo.yaml"), SCRIPT_DEMO);
  writeFileSync(join(verdikt, "scripts", "check.sh"), CHECK, { mode: 0o755 });
  writeFileSync(join(verdikt, "scripts", "verify.sh"), VERIFY, {
    mode: 0o755,
  });
}

function writePersonalPipedFlow(home: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "piped.yaml"), PIPED);
  writeFileSync(join(verdikt, "scripts", "open-pr.sh"), OPEN_PR, {
    mode: 0o755,
  });
  writeFileSync(join(verdikt, "scripts", "review-pr.sh"), REVIEW_PR, {
    mode: 0o755,
  });
}

function writePersonalLoopedFlow(home: string, flow = LOOPED): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "looped.yaml"), flow);
  for (const [name, script] of [
    ["build.sh", BUILD],
    ["lint.sh", "#!/bin/sh\nexit 0\n"],
    ["test.sh", FAILING_TEST],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), script, { mode: 0o755 });
  }
}

function writePersonalAskedFlow(home: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "asked.yaml"), ASKED);
  writeFileSync(join(verdikt, "scripts", "greet.sh"), GREET, { mode: 0o755 });
}

function writePersonalChosenFlow(
  home: string,
  flow: string,
  build = BUILD_WAY,
): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "chosen.yaml"), flow);
  for (const [name, body] of [
    ["build-way.sh", build],
    ["ship.sh", SHIP],
    ["answer.sh", ANSWER],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
}

function writePersonalTriedFlow(home: string, seen: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "tried.yaml"), TRIED);
  for (const [name, body] of [
    ["try-way.sh", tryWayScript(seen)],
    ["ship-way.sh", SHIP_WAY],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function askBanner(page: Page): Locator {
  return page.getByRole("form", { name: "Answer the step" });
}

function approveBanner(page: Page): Locator {
  return page.getByRole("group", { name: "Approve the step" });
}

function repoWithProjectScriptFlow(name: string, flow: string): ScriptRepo {
  const platform = repoWithSkills();
  mkdirSync(join(platform.root, ".verdikt", "flows"), { recursive: true });
  mkdirSync(join(platform.root, "scripts"), { recursive: true });
  writeFileSync(join(platform.root, ".verdikt", "flows", `${name}.yaml`), flow);
  writeFileSync(join(platform.root, "scripts", "check.sh"), FIRST_CHECK, {
    mode: 0o755,
  });
  commitAll(platform.root, "add the flow and its script");
  return platform;
}

function startQuestion(page: Page): Locator {
  return page.getByRole("dialog");
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function stepSessionRow(page: Page, title: string | RegExp): Locator {
  return tasksTree(page).getByRole("treeitem", { level: 3, name: title });
}

function flowRunLine(page: Page): Locator {
  return page.getByRole("region", { name: "Flow run", exact: true });
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow" });
}

async function bottomOf(bar: Locator): Promise<number> {
  const box = await bar.boundingBox();
  if (box === null) throw new Error("The bar is not on screen");
  return box.y + box.height;
}

async function cutIn(card: Locator): Promise<string[]> {
  return card.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    return [...element.querySelectorAll("*")]
      .filter((child) => {
        const box = child.getBoundingClientRect();
        return box.width > 0 && (box.right > right || box.left < left);
      })
      .map((child) => child.textContent);
  });
}

async function isWhole(label: Locator): Promise<boolean> {
  return label.evaluate(
    (element) => element.scrollWidth <= element.clientWidth,
  );
}

async function focusTerminal(page: Page): Promise<void> {
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
}

async function endStepWithMarker(page: Page, reply: string): Promise<void> {
  const fields = { last_assistant_message: `${reply}\n\n${MARKER}` };
  await page.keyboard.type(`hook Stop ${JSON.stringify(fields)}`);
  await page.keyboard.press("Enter");
}

test("a flow token starts its task named after the argument and its first step's session titled by its skill, goes on at the step-done marker in a new session with a fresh conversation, waits for Next step, and reads Done once its last step is over", async () => {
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
    expect(first.args.slice(-2)).toEqual([
      "--",
      `/verdikt-flow:research ${ARGUMENT}`,
    ]);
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
    expect(second.args.slice(-2)).toEqual([
      "--",
      `/verdikt-flow:implement ${ARGUMENT}`,
    ]);
    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/sessions/(?!${sessionId})[\\w-]+$`, "u"),
    );
    const secondUrl = page.url();
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    await expect(
      tasksTree(page).getByRole("treeitem", {
        level: 2,
        name: "Flow /demo step 2 of 3",
      }),
    ).toBeVisible();
    await expect(stepSessionRow(page, `/research ${ARGUMENT}`)).toBeVisible();
    await expect(stepSessionRow(page, `/implement ${ARGUMENT}`)).toBeVisible();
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
    expect(third.args.slice(-2)).toEqual([
      "--",
      `/verdikt-flow:review ${ARGUMENT}`,
    ]);
    await expect(page).not.toHaveURL(secondUrl);
    await expect(flowStrip(page)).toContainText("Step 3 of 3");
    await expect(flowStrip(page)).not.toContainText("Done");
    await expect(
      flowStrip(page).getByRole("button", { name: /Next step/u }),
    ).toHaveCount(0);

    await focusTerminal(page);
    await typeHook(page, "Stop", { last_assistant_message: "All reviewed." });
    await expect(flowStrip(page)).toContainText("Done");
    await expect(flowStrip(page).getByRole("button")).toHaveAccessibleName(
      "Flow actions",
    );

    await openTaskView(page, taskId);
    const sessions = page.getByRole("region", { name: "Sessions" });
    await expect(sessions).toContainText("3 sessions of /demo are in the flow");
    await expect(
      sessions.getByRole("link", { name: "New standalone session" }),
    ).toBeVisible();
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

    await expect(taskDocumentList(page)).toBeVisible();
    await taskDocumentRow(page, "task.md").getByRole("link").click();
    await expect(documentHeader(page)).toBeVisible();

    expect(await bottomOf(documentHeader(page))).toBe(
      await bottomOf(flowStrip(page)),
    );
  });
});

test("a flow goes from a skill step to a script step that exits 0, then to one that exits 1, whose read-only page streams its log, says how it ended and stops the flow on a red banner offering Retry and Skip", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalScriptFlow(await homeOf(app));
    const { taskId } = await submitSession(page, `/demo ${ARGUMENT}`);
    await expectTerminalText(page, "fake claude");
    await comeBackToTheApp(page);
    await expect(flowStrip(page)).toContainText("Step 1 of 3");
    await expect(
      flowStrip(page).getByRole("button", {
        name: "Next step: check",
      }),
    ).toBeVisible();

    await focusTerminal(page);
    await endStepWithMarker(page, "The research is written.");
    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/runs/[\\w-]+/steps/1$`, "u"),
    );
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    await expect(stepArea(page)).toContainText("the input reached the check");
    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/runs/[\\w-]+/steps/2$`, "u"),
    );
    expect(claudeStarts()).toHaveLength(1);

    await expect(flowStrip(page)).toContainText("Step 3 of 3");
    await expect(stepArea(page)).toContainText("Exited with code 1");
    await expect(flowStrip(page)).not.toContainText("Goes on by itself");
    await expect(flowStrip(page)).not.toContainText("Done");
    await expect(
      flowStrip(page).getByText("Log", { exact: true }),
    ).toBeVisible();
    await expect(stepArea(page)).toContainText("./scripts/verify.sh");
    await expect(stepArea(page)).toContainText(`verifying ${ARGUMENT}`);
    await expect(stepArea(page)).toContainText("2 checks failed");
    await expect(stepArea(page)).toContainText(
      "Read-only log. This step runs a command; there is nothing to answer.",
    );
    await expect(stepArea(page)).toContainText(/exit 1 · \d+s/u);
    await expect(page.getByRole("banner")).toContainText("verify");
    const failed = page.getByRole("alert").filter({ hasText: "Step 3 failed" });
    await expect(failed.getByRole("button", { name: "Retry" })).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await failed.getByRole("button", { name: "Skip" }).click();
    await expect(failed).toBeHidden();
  });
});

test("Next step on a task that is off turns it on, and the script of the next step runs", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalScriptFlow(await homeOf(app));
    const { taskId } = await submitSession(page, `/demo ${ARGUMENT}`);
    await expectTerminalText(page, "fake claude");
    await openTaskView(page, taskId);
    await page.getByRole("button", { name: "Turn off", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Turn on", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Next step: check" }).click();
    await stepSessionRow(page, "check").getByRole("link").click();

    await expect(stepArea(page)).toContainText("the input reached the check");
    await openTaskView(page, taskId);
    await expect(
      page.getByRole("button", { name: "Turn off", exact: true }),
    ).toBeVisible();
  });
});

test("a flow that starts with a project script asks one question at Start, then opens the page of its first step, where the script runs", async () => {
  const platform = repoWithProjectScriptFlow("checked", CHECKED);
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await prompt(page).fill(`/checked ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(startQuestion(page)).toContainText(
      "Run the script of this flow?",
    );
    await expect(startQuestion(page)).toContainText(
      "Each script runs as you, with the network.",
    );
    await expect(startQuestion(page)).toContainText("scripts/check.sh");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await startQuestion(page)
      .getByRole("button", { name: "Trust and start" })
      .click();

    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u);
    await expect(startQuestion(page)).toBeHidden();
    await expect(flowStrip(page)).toContainText("Step 1 of 2");
    await expect(stepArea(page)).toContainText(
      `the first check ran on ${ARGUMENT}`,
    );
    expect(claudeStarts()).toHaveLength(0);

    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/sessions\/[\w-]+$/u);
    await expect.poll(() => claudeStarts()).toHaveLength(1);
  });
});

test("a script step records an output with the agent command, and the script after it reads it on its stdin and prints it in its log", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalPipedFlow(await homeOf(app));
    await prompt(page).fill(`/piped ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/1$/u);
    await expect(flowStrip(page)).toContainText("Step 2 of 3");
    await expect(stepArea(page)).toContainText(`reviewing ${PR_URL}`);
    await expect(stepArea(page)).toContainText("Exited with code 1");
    expect(claudeStarts()).toHaveLength(0);
  });
});

test("a version 2 flow follows the answer of a step past the step it skips, goes back on a failed test as many times as its max: allows, then waits until One more round goes back once more", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalLoopedFlow(await homeOf(app));
    await prompt(page).fill(`/looped ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    const limit = page
      .getByRole("status")
      .filter({ has: page.getByRole("button", { name: "One more round" }) });
    await expect(limit).toContainText(
      "Went back to build 1 time, the most this flow allows",
    );
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/3$/u);
    await expect(flowStrip(page)).toContainText("Step 3 of 3");
    await expect(flowStrip(page)).not.toContainText("Step 3 of 3, round");
    await expect(
      flowStrip(page).getByRole("button", { name: /^test · round 2 of 2/u }),
    ).toBeVisible();
    await flowStrip(page)
      .getByRole("button", { name: /^Step 3 of 3/u })
      .hover();
    const steps = page.getByRole("list", { name: "Steps of the run" });
    await expect(steps).toContainText("2. lint: Skipped");
    await expect(steps).toContainText("3. test: Failed");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await page.keyboard.press("Escape");
    await expect(steps).toBeHidden();

    await limit.getByRole("button", { name: "One more round" }).click();
    await expect(page).toHaveURL(
      /\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/[45]$/u,
    );
    await expect(flowStrip(page)).toContainText("Step 3 of 3");
    await expect(limit).toContainText(
      "Went back to build 1 time, the most this flow allows",
    );
    await flowStrip(page)
      .getByRole("button", { name: /^test · round 3$/u })
      .click();
    const runs = page.getByRole("menu");
    await expect(runs).toContainText("Rounds of test");
    await expect(runs.getByRole("menuitemradio")).toHaveCount(3);
    await expect(
      runs.getByRole("menuitemradio", { name: /^Round 3 ?,/u }),
    ).toHaveAttribute("aria-checked", "true");
    await runs.getByRole("menuitemradio", { name: /^Round 2 ?,/u }).click();
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/3$/u);
    await expect(
      flowStrip(page).getByRole("button", { name: /^test · round 2 of 2/u }),
    ).toBeVisible();
    expect(claudeStarts()).toHaveLength(0);
  });
});

test("the flow strip keeps the round and the whole name of the next step at every width, and gives up the place of the step first", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalLoopedFlow(await homeOf(app), LONG_LOOPED);
    await prompt(page).fill(`/looped ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");
    await stepSessionRow(page, /^build · 1/u)
      .getByRole("link")
      .click();

    const next = flowStrip(page).getByRole("link", {
      name: "Open step 3: check-it-all",
    });
    const round = flowStrip(page).getByRole("button", { name: /^Round 1/u });
    const place = flowStrip(page).getByRole("button", { name: "Step 1 of 3" });
    await expect(place).toBeInViewport({ ratio: 1 });
    for (const width of [1000, 900, 800, 720]) {
      await page.setViewportSize({ width, height: 600 });
      for (const label of [next, round]) {
        await expect(label).toBeInViewport({ ratio: 1 });
        await expect
          .poll(() => isWhole(label.locator("span").first()))
          .toBe(true);
      }
    }
    await expect(place).not.toBeInViewport();
  });
});

test("an ask: step suspends the run until its question is answered in the banner, and a confirm: true step after it runs, with the answer on its stdin, only once approved", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalAskedFlow(await homeOf(app));
    await prompt(page).fill(`/asked ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(askBanner(page)).toContainText(`Who reviews ${ARGUMENT}?`);
    const go = askBanner(page).getByRole("button", { name: "Continue" });
    await expect(go).toBeDisabled();
    await askBanner(page)
      .getByRole("textbox", { name: "Reviewer" })
      .fill("ana");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await go.click();

    await expect(askBanner(page)).toBeHidden();
    await expect(approveBanner(page)).toContainText("./scripts/greet.sh");
    await approveBanner(page).getByRole("button", { name: "Approve" }).click();

    await expect(approveBanner(page)).toBeHidden();
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/1$/u);
    await expect(stepArea(page)).toContainText("greeted");
    await expect(stepArea(page)).toContainText('"reviewer":"ana"');
    expect(claudeStarts()).toHaveLength(0);
  });
});

test("a choose: step suspends the run on a card that lists the variants of the foreach: step before it, and the variant kept goes on as the outcome of the step", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalChosenFlow(await homeOf(app), CHOSEN);
    await prompt(page).fill(`/chosen ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(choiceCard(page)).toContainText("Which build goes on?");
    await expect(choiceCard(page)).toContainText("Step pick of /chosen");
    const keep = choiceCard(page).getByRole("button", { name: /^Keep/u });
    await expect(keep).toBeDisabled();
    await choiceCard(page).getByRole("radio", { name: "fancy" }).check();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await choiceCard(page).getByRole("button", { name: "Keep fancy" }).click();

    await expect(choiceCard(page)).toBeHidden();
    await stepSessionRow(page, /ship/u).getByRole("link").click();
    await expect(stepArea(page)).toContainText("shipped");
    await expect(stepArea(page)).toContainText('"outcome":"fancy"');
    expect(claudeStarts()).toHaveLength(0);
  });
});

test("a notify: script answers a choose: step with the agent command, and the run goes on without anyone answering in the app", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalChosenFlow(await homeOf(app), NOTIFIED);
    await prompt(page).fill(`/chosen ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await stepSessionRow(page, /ship/u).getByRole("link").click();
    await expect(stepArea(page)).toContainText("shipped");
    await expect(stepArea(page)).toContainText('"outcome":"fancy"');
    await expect(choiceCard(page)).toBeHidden();
  });
});

test("the choice card holds the long names of its variants' documents while the changes of one are open beside it, at every width", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalChosenFlow(await homeOf(app), CHOSEN, LONG_NAMES);
    await prompt(page).fill(`/chosen ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(
      choiceCard(page).getByRole("button", { name: `${LONG_NAME} of plain` }),
    ).toBeVisible();
    await choiceCard(page)
      .getByRole("button", { name: /^Changes of plain/u })
      .click();
    await expect(
      taskPanel(page).getByRole("region", { name: "Changed files" }),
    ).toContainText(LONG_NAME);
    for (const width of [1100, 1280, 1500]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => cutIn(choiceCard(page))).toEqual([]);
    }
  });
});

test("the variants checked at launch each run from the same start, the card shows what each changed, and Keep leaves only the winner's change in the worktree and the artifacts of each as task documents, the winner's under their own name", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  writeFileSync(join(platform.root, "notes.txt"), "start\n");
  commitAll(platform.root, "add the notes");
  const seen = join(platform.root, "..", "seen.log");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    writePersonalTriedFlow(await homeOf(app), seen);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await pressNewTask(app);
    await chooseFlowsFrom(page, /^Personal/u);
    await flowOption(page, "/tried").click();
    await page.getByRole("link", { name: /^Continue with \/tried/u }).click();
    const form = page.getByRole("form", { name: "Inputs of /tried" });
    await form.getByRole("checkbox", { name: "Run wild" }).uncheck();
    await form.getByRole("button", { name: /^Launch/u }).click();

    const variants = choiceCard(page)
      .getByRole("radiogroup", { name: "Variants" })
      .getByRole("group");
    await expect(variants).toHaveText(
      [
        /careful.*2 files \+2 −1/u,
        /terse.*2 files \+2 −1/u,
        /quick.*2 files \+2 −1/u,
      ],
      { timeout: 45_000 },
    );
    expect(readFileSync(seen, "utf8")).toBe(
      [
        "careful saw start with []",
        "terse saw start with []",
        "quick saw start with []",
        "",
      ].join("\n"),
    );
    await expect(tasksTree(page)).toContainText("try · 3 variants");
    await expect(tasksTree(page)).not.toContainText("wild");

    await choiceCard(page)
      .getByRole("button", { name: /^Changes of careful/u })
      .click();
    await expect(
      taskPanel(page).getByRole("region", { name: "Changed files" }),
    ).toContainText("variant-careful.txt");
    await taskPanel(page)
      .getByRole("button", {
        name: "Close Changes",
        includeHidden: true,
      })
      .click();
    await expect(
      taskDocumentRow(page, "summary.md").getByRole("img", {
        name: "3 versions",
      }),
    ).toBeVisible();
    await expect(taskDocumentRow(page, "task.md")).toHaveCount(1);

    await choiceCard(page).getByRole("radio", { name: "terse" }).check();
    await choiceCard(page).getByRole("button", { name: "Keep terse" }).click();
    await expect(choiceCard(page)).toBeHidden();
    await stepSessionRow(page, /ship-way/u)
      .getByRole("link")
      .click();
    await expect(stepArea(page)).toContainText("notes: terse");
    await expect(stepArea(page)).toContainText("files: variant-terse.txt");
    await expect(stepArea(page)).not.toContainText("variant-careful.txt");
    await expect(stepArea(page)).not.toContainText("variant-quick.txt");

    await taskDocumentRow(page, "summary.md").getByRole("link").click();
    await taskPanel(page).getByRole("combobox", { name: "Version" }).click();
    await expect(page.getByRole("option")).toHaveText([
      /^Run 1 · terse\s*in the worktree · kept$/u,
      /^Run 1 · careful\s*not kept$/u,
      /^Run 1 · quick\s*not kept$/u,
    ]);
  });
});

test("a run suspended on an ask: step is still suspended, with its question in the banner, after Verdikt is quit and opened again, and an answer then an approval turn its task on and run the script once", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        writePersonalAskedFlow(await homeOf(app));
        await prompt(page).fill(`/asked ${ARGUMENT}`);
        await page.keyboard.press("ControlOrMeta+Enter");
        await expect(askBanner(page)).toContainText(`Who reviews ${ARGUMENT}?`);
      },
      { home },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(
          tasksTree(page).getByRole("treeitem", {
            level: 1,
            name: /, 1 step needs you$/u,
          }),
        ).toBeVisible();
        await stepSessionRow(page, "ask").getByRole("link").click();
        await expect(askBanner(page)).toContainText(`Who reviews ${ARGUMENT}?`);
        await askBanner(page)
          .getByRole("textbox", { name: "Reviewer" })
          .fill("ana");
        await askBanner(page).getByRole("button", { name: "Continue" }).click();
        await expect(approveBanner(page)).toContainText("./scripts/greet.sh");
        const [, taskId = ""] = /\/tasks\/([\w-]+)/u.exec(page.url()) ?? [];
        await openTaskView(page, taskId);
        await page
          .getByRole("button", { name: "Turn off", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "Turn on", exact: true }),
        ).toBeVisible();
        await stepSessionRow(page, "greet").getByRole("link").click();
        await approveBanner(page)
          .getByRole("button", { name: "Approve" })
          .click();
        await expect(stepArea(page)).toContainText("greeted");
        await openTaskView(page, taskId);
        await expect(
          page.getByRole("button", { name: "Turn off", exact: true }),
        ).toBeVisible();
        expect(
          readFileSync(join(await homeOf(app), "greets"), "utf8").split("\n"),
        ).toEqual(["ran", ""]);
      },
      { home },
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("rejecting a confirm: true step ends its run without running it", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalAskedFlow(await homeOf(app));
    await prompt(page).fill(`/asked ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await askBanner(page)
      .getByRole("textbox", { name: "Reviewer" })
      .fill("ana");
    await askBanner(page).getByRole("button", { name: "Continue" }).click();
    await approveBanner(page).getByRole("button", { name: "Reject" }).click();

    await expect(approveBanner(page)).toBeHidden();
    await expect(stepArea(page)).toContainText(
      "This step ended its run before it ran.",
    );
    await expect(stepArea(page)).not.toContainText("greeted");
    expect(claudeStarts()).toHaveLength(0);
  });
});

test("the page of a task shows its run folded, unfolds into its steps with the round of the step that went back, and opens the log of an earlier round", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalLoopedFlow(await homeOf(app));
    await prompt(page).fill(`/looped ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/3$/u);
    const [, taskId = ""] = /\/tasks\/([\w-]+)\//u.exec(page.url()) ?? [];

    await openTaskView(page, taskId);
    const line = flowRunLine(page);
    const unfold = line.getByRole("button", { name: /\/looped/u });
    await expect(unfold).toHaveAttribute("aria-expanded", "false");
    await expect(unfold).toContainText("test · round 2 of 2");
    await expect(unfold).toContainText("Step 3 of 3");

    await unfold.focus();
    await page.keyboard.press("ArrowRight");
    await expect(unfold).toHaveAttribute("aria-expanded", "true");
    const steps = line.getByRole("list", { name: "Steps", exact: true });
    await expect(line).not.toContainText("working tree");
    await expect(steps.getByRole("listitem")).toHaveCount(3);
    await expect(steps).toContainText("Skipped");
    await expect(steps).toContainText("2 rounds");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    const first = steps.getByRole("link", { name: /^Failed Round 1 /u });
    await expect(first).toContainText(/exit 1 · \d+s/u);
    await first.click();
    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/runs/[\\w-]+/steps/1$`, "u"),
    );
    await expect(stepArea(page)).toContainText("Exited with code 1");
  });
});

test("the run of a task shows as a read-only graph of the flow it started with, a node fills the panel with its runs, and esc goes back to the list", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const home = await homeOf(app);
    writePersonalLoopedFlow(home);
    await prompt(page).fill(`/looped ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/3$/u);
    const [, taskId = ""] = /\/tasks\/([\w-]+)\//u.exec(page.url()) ?? [];
    writeFileSync(
      join(home, ".verdikt", "flows", "looped.yaml"),
      "description: Changed during the run\nversion: 2\nsteps:\n  - run: ./scripts/lint.sh\n    id: other\n",
    );

    await openTaskView(page, taskId);
    const line = flowRunLine(page);
    await line.getByRole("button", { name: /\/looped/u }).click();
    await line.getByRole("button", { name: "Graph", exact: true }).click();
    const graph = line.getByRole("group", { name: "Flow graph" });
    await expect(graph).toContainText("Read only");
    for (const name of [/^build\b/u, /^lint\b/u, /^Failed test\b/u]) {
      await expect(graph.getByRole("button", { name })).toBeVisible();
    }
    await expect(graph.locator("[data-step]")).toHaveCount(3);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }

    await graph.getByRole("button", { name: /^Failed test\b/u }).click();
    const panel = line.getByRole("region", { name: "Step test" });
    await expect(panel).toContainText("Rounds · 2");
    await expect(
      panel.getByRole("list", { name: "Rounds" }).getByRole("listitem"),
    ).toHaveCount(2);

    await page.keyboard.press("Escape");
    await expect(graph).toHaveCount(0);
    await expect(
      line.getByRole("list", { name: "Steps", exact: true }),
    ).toBeVisible();
  });
});

test("a command a flow requires that this machine lacks blocks its Start with its message, and Cancel keeps the prompt", async () => {
  const platform = repoWithProjectScriptFlow("needy", NEEDY);
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await prompt(page).fill(`/needy ${ARGUMENT}`);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(startQuestion(page)).toContainText(
      "This flow requires a command Verdikt cannot find",
    );
    await expect(
      startQuestion(page).getByRole("list", { name: "Missing commands" }),
    ).toContainText("verdikt-e2e-missing-tool");
    await expect(
      startQuestion(page).getByRole("button", { name: "Trust and start" }),
    ).toHaveCount(0);
    await startQuestion(page).getByRole("button", { name: "Cancel" }).click();

    await expect(startQuestion(page)).toBeHidden();
    await expect(prompt(page)).toHaveValue(`/needy ${ARGUMENT}`);
    await expect(page).not.toHaveURL(/\/tasks\//u);
  });
});

const REVIEWED = `description: Implement, review with Codex, then ship
steps:
  - skill: implement
    then: goes-on
  - skill: review
    id: review
    agent: codex
    then: goes-on
    outputs:
      verdict: { type: text, required: true }
  - skill: ship
    args: \${{ steps.review.outputs.verdict }}
`;

function repoWithReviewedFlow(): ScriptRepo {
  const platform = repoWithSkills();
  const ship = join(platform.root, ".claude", "skills", "ship");
  mkdirSync(ship, { recursive: true });
  writeFileSync(join(ship, "SKILL.md"), "Do the ship.\n");
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "reviewed.yaml"), REVIEWED);
  commitAll(platform.root, "add the skills and the flow");
  return platform;
}

test("a Codex step plays the review skill in a session of its own, the outputs it records feed the next Claude step, and the task names the step's agent", async () => {
  const platform = repoWithReviewedFlow();
  scratch.push(platform);
  const codexBin = fakeCodex(
    {
      reply: "The change reads well.\n<verdikt-step-done/>",
      outputs: { verdict: "approve" },
    },
    { trusts: platform.root },
  );
  const claude = fakeClaude();
  const env = { ...claude, PATH: `${codexBin}:${claude.PATH ?? ""}` };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const { taskId } = await submitSession(page, `/reviewed ${ARGUMENT}`);
      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      const first = await nextClaudeStart(0);
      expect(first.args.slice(-2)).toEqual([
        "--",
        `/verdikt-flow:implement ${ARGUMENT}`,
      ]);

      await focusTerminal(page);
      await endStepWithMarker(page, "The code is written.");
      await expect.poll(() => codexRuns().length).toBe(1);
      const [review] = codexRuns();
      expect(review?.args).not.toContain("exec");
      expect(review?.args.at(-1)).toContain("SKILL.md");

      const third = await nextClaudeStart(1);
      expect(third.args.at(-1)).toContain("approve");
      expect(codexRuns()).toHaveLength(1);
      await expect(flowStrip(page)).toContainText("Step 3 of 3");
      const reviewRow = stepSessionRow(page, /\/review.* · Codex(, off)?$/u);
      await expect(reviewRow).toBeVisible();
      await reviewRow.click();
      await expect.poll(() => codexRuns().length).toBe(2);
      expect(codexRuns()[1]?.args[0]).toBe("resume");
      expect(codexRuns()[1]?.args.at(-1)).toBe(review?.conversation);
      await expectTerminalText(page, "fake codex");

      await openTaskView(page, taskId);
      const line = flowRunLine(page);
      await line.getByRole("button", { name: /\/reviewed/u }).click();
      const steps = line.getByRole("list", { name: "Steps", exact: true });
      const reviewed = steps
        .getByRole("listitem")
        .filter({ hasText: "review" })
        .first();
      await expect(reviewed).toContainText("Codex");
      await expect(steps).toContainText("approve");
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }
    },
    { env },
  );
});

const REVIEWED_BY_GROK = `description: Review with Grok, then ship
steps:
  - skill: review
    id: review
    agent: grok
    then: goes-on
    outputs:
      verdict: { type: text, required: true }
  - skill: ship
    args: \${{ steps.review.outputs.verdict }}
`;

test("a Grok step plays in a session of its own in the task's new worktree, and the outputs it records feed the next Claude step", async () => {
  const platform = repoWithReviewedFlow();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  writeFileSync(join(flows, "grok-first.yaml"), REVIEWED_BY_GROK);
  commitAll(platform.root, "add a flow with Grok");
  const grokBin = fakeGrok({
    reply: "The change reads well.\n<verdikt-step-done/>",
    outputs: { verdict: "approve" },
  });
  const claude = fakeClaude();
  const env = { ...claude, PATH: `${grokBin}:${claude.PATH ?? ""}` };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, `/grok-first ${ARGUMENT}`);

      const next = await nextClaudeStart(0);
      expect(next.args.at(-1)).toContain("approve");
      expect(grokRuns()).toHaveLength(1);
      const [review] = grokRuns();
      expect(review?.cwd).not.toBe(platform.root);
      expect(review?.args).toContain("Bash(verdikt *)");
      expect(review?.args.at(-1)).toContain("SKILL.md");
    },
    { env },
  );
});

const GOES_ON = `description: Go on from conversations
steps:
  - skill: review
    agent: codex
    then: goes-on
  - skill: ship
    agent: codex
    session: reuse
    then: goes-on
  - skill: review
    agent: grok
    then: goes-on
  - skill: ship
    agent: grok
    session: fork
    then: goes-on
`;

test("Codex and Grok steps go on in the conversation of the step before, or fork it, and are told what a step is again", async () => {
  const platform = repoWithReviewedFlow();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  writeFileSync(join(flows, "goes-on.yaml"), GOES_ON);
  commitAll(platform.root, "add a flow that goes on");
  const done = { reply: "Done.\n<verdikt-step-done/>", outputs: {} };
  const codexBin = fakeCodex(done, { trusts: platform.root });
  const grokBin = fakeGrok(done);
  const claude = fakeClaude();
  const env = {
    ...claude,
    PATH: `${codexBin}:${grokBin}:${claude.PATH ?? ""}`,
  };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, `/goes-on ${ARGUMENT}`);

      await expect.poll(() => grokRuns().length, { timeout: 60_000 }).toBe(2);
      const [first, second] = codexRuns();
      expect(codexRuns()).toHaveLength(2);
      expect(second?.args[0]).toBe("resume");
      expect(second?.args.at(-2)).toBe(first?.conversation);
      expect(second?.args.at(-1)).toContain(MARKER);
      const [read, forked] = grokRuns();
      expect(argumentAfter(forked?.args ?? [], "--resume")).toBe(
        read?.conversation,
      );
      expect(forked?.args).toContain("--fork-session");
      expect(forked?.args.at(-1)).toContain(MARKER);
    },
    { env },
  );
});

const GROK_ALONE = `description: Review with Grok
steps:
  - skill: review
    agent: grok
`;

for (const { why, given, said } of [
  {
    why: "in a folder Grok does not trust",
    given: { FAKE_GROK_UNTRUSTED: "1" },
    said: "Run grok --trust once in the main folder",
  },
  {
    why: "with Grok signed out",
    given: { FAKE_GROK_SIGNED_OUT: "1" },
    said: "Run grok login in a terminal",
  },
]) {
  test(`a Grok step ${why} does not start, and says what to do`, async () => {
    const platform = repoWithSkills();
    scratch.push(platform);
    const flows = join(platform.root, ".verdikt", "flows");
    mkdirSync(flows, { recursive: true });
    writeFileSync(join(flows, "grok-alone.yaml"), GROK_ALONE);
    commitAll(platform.root, "add the skills and the flow");
    const grokBin = fakeGrok({ reply: "Reviewed.", outputs: {} }, given);
    const claude = fakeClaude();
    const env = { ...claude, PATH: `${grokBin}:${claude.PATH ?? ""}` };
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        const { taskId } = await submitSession(page, `/grok-alone ${ARGUMENT}`);

        await expect(
          page.getByRole("alert").filter({ hasText: "Step 1 failed" }),
        ).toBeVisible();
        await openTaskView(page, taskId);
        const line = flowRunLine(page);
        await line.getByRole("button", { name: /\/grok-alone/u }).click();
        await expect(
          line.getByRole("list", { name: "Steps", exact: true }),
        ).toContainText(said);
        expect(grokRuns()).toHaveLength(0);
        await expectNoAccessibilityViolations(page, { electron: true });
      },
      { env },
    );
  });
}

test("a Grok step that ends without the marker waits for the person, and its cost is counted", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "grok-alone.yaml"), GROK_ALONE);
  commitAll(platform.root, "add the skills and the flow");
  const grokBin = fakeGrok({
    reply: "Which branch should I review?",
    outputs: {},
  });
  const claude = fakeClaude();
  const env = { ...claude, PATH: `${grokBin}:${claude.PATH ?? ""}` };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, `/grok-alone ${ARGUMENT}`);

      await expectTerminalText(page, "Which branch should I review?");
      await focusTerminal(page);
      await page.keyboard.type("the current one");
      await page.keyboard.press("Enter");
      await expectTerminalText(page, "fake grok did: the current one");
      expect(grokRuns()).toHaveLength(1);

      await insightsRow(page).click();
      await expect(
        page.getByRole("main", { name: "Insights" }).getByText("$0.52").first(),
      ).toBeVisible();
    },
    { env },
  );
});

const CODEX_FIRST = `description: Review with Codex first
steps:
  - skill: review
    agent: codex
`;

test("a flow whose first step is a Codex step plays in the task's new worktree", async () => {
  const platform = repoWithSkills();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "codex-first.yaml"), CODEX_FIRST);
  commitAll(platform.root, "add the skills and the flow");
  const codexBin = fakeCodex(
    { reply: "Reviewed.", outputs: {} },
    { trusts: platform.root },
  );
  const claude = fakeClaude();
  const env = { ...claude, PATH: `${codexBin}:${claude.PATH ?? ""}` };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, `/codex-first ${ARGUMENT}`);

      await expect.poll(() => codexRuns().length).toBe(1);
      const [review] = codexRuns();
      expect(review?.cwd).not.toBe(platform.root);
      expect(review?.args.at(-1)).toContain("SKILL.md");
    },
    { env },
  );
});
