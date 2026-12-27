import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { worktreeOnceAdded } from "./created-task.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { sessionTerminal } from "./session-screen.js";
import { shots } from "./shots.js";
import { expectTerminalText } from "./terminal-screen.js";

const FLOW_FILE = ".verdikt/flows/improve-tools.yaml";
const FILES = [
  ".claude/skills/improve-tools/SKILL.md",
  ".claude/skills/open-pr/SKILL.md",
  "scripts/note-tools.sh",
  "scripts/check-tools.sh",
  "scripts/drop-tools.sh",
  FLOW_FILE,
];

const FIND_FILE = ".verdikt/tools/clients/find.sh";
const SEARCH_FILE = ".verdikt/tools/clients/search.sh";
const SLOW_MS = 30_000;
const SUMMARY = "clients/find now says that it needs the exact name.";
const STEP_DONE = "<verdikt-step-done/>";
const KEEP_QUESTION = "Keep these changes?";

const FIND = `# Find a client.
# inputs:
#   name: { type: text, required: true }
echo "no client" >&2
exit 1
`;

const FIND_FIXED = `# Find a client by its exact name.
# inputs:
#   name: { type: text, required: true }
printf 'Give the exact name, such as Nova Films, not %s' "$2"
`;

const SEARCH = `# Search the clients by a part of their name.
echo "Nova Films"
`;

interface Said {
  code: string;
  out: string;
  err: string;
}

interface ImproveRun {
  worktree: string;
  say: (words: string) => Promise<Said>;
}

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function openExample(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
  await page.getByRole("link", { name: "New flow" }).click();
  await page.getByRole("button", { name: "Example" }).click();
}

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function commitOnItsRemote({ root }: ScriptRepo): void {
  commitAll(root, "add tools and a flow that improves them");
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

async function addExample(page: Page): Promise<void> {
  await openExample(page);
  await page
    .getByRole("region", { name: "/improve-tools" })
    .getByRole("button", { name: "Add to platform" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "/improve-tools" }),
  ).toBeVisible();
}

async function repoWithExample(
  app: ElectronApplication,
  page: Page,
): Promise<ScriptRepo> {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  put(platform.root, FIND_FILE, FIND);
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await addExample(page);
  commitOnItsRemote(platform);
  return platform;
}

function sayIn(page: Page, worktree: string): ImproveRun["say"] {
  let typed = 0;
  return async (words) => {
    typed += 1;
    const names = ["out", "err", "code"].map((kind) => `${kind}${typed}`);
    const [out = "", err = "", code = ""] = names;
    await focusTerminal(page);
    await page.keyboard.type(
      `shell "$VERDIKT_COMMAND" ${words} >${out} 2>${err}; echo $? >${code}`,
    );
    await page.keyboard.press("Enter");
    const read = (name: string): string => {
      const path = join(worktree, name);
      return existsSync(path) ? readFileSync(path, "utf8").trimEnd() : "";
    };
    await expect.poll(() => read(code), { timeout: SLOW_MS }).not.toBe("");
    return { code: read(code), out: read(out), err: read(err) };
  };
}

async function focusTerminal(page: Page): Promise<void> {
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
}

async function trustScripts(page: Page): Promise<void> {
  const scripts = page.getByRole("dialog", {
    name: "Run the 3 scripts of this flow?",
  });
  await expect(scripts).toContainText("check-tools.sh", { timeout: SLOW_MS });
  await expect(async () => {
    if ((await scripts.count()) > 0) {
      await scripts
        .getByRole("button", { name: /^Trust and start/u })
        .click({ timeout: 2000 });
    }
    await expect(scripts).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: SLOW_MS });
}

async function launch(
  app: ElectronApplication,
  page: Page,
  { root, asks }: { root: string; asks: boolean },
): Promise<ImproveRun> {
  await openNewTask(app, page);
  await prompt(page).fill("/improve-tools");
  await page.keyboard.press("ControlOrMeta+Enter");
  if (asks) await trustScripts(page);
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/sessions\//u);
  await expectTerminalText(page, "fake claude", { timeout: SLOW_MS });
  const [, taskId = ""] = /\/tasks\/([\w-]+)/u.exec(page.url()) ?? [];
  const worktree = worktreeOnceAdded(root, taskId);
  return { worktree, say: sayIn(page, worktree) };
}

async function endStep(page: Page): Promise<void> {
  await focusTerminal(page);
  const said = { last_assistant_message: `Done.\n\n${STEP_DONE}` };
  await page.keyboard.type(`hook Stop ${JSON.stringify(said)}`);
  await page.keyboard.press("Enter");
}

async function recordChanges(
  page: Page,
  { worktree, say }: ImproveRun,
  summary: string,
): Promise<void> {
  const folder = join(".verdikt", "tasks", basename(worktree));
  const changes = join(folder, "changes.md");
  put(
    worktree,
    changes,
    `# Changes\n\n${summary}\n\n## Why\n\nOne run failed.\n`,
  );
  for (const output of [`summary="${summary}"`, `changes="${changes}"`]) {
    await expect(say(`output ${output}`)).resolves.toMatchObject({ code: "0" });
  }
  await endStep(page);
}

function question(page: Page): Locator {
  return page.getByRole("form", { name: "Answer the step" });
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

async function expectAsked(page: Page): Promise<void> {
  await expect(question(page)).toContainText(`${KEEP_QUESTION} ${SUMMARY}`, {
    timeout: SLOW_MS,
  });
}

async function answer(page: Page, name: string): Promise<void> {
  await question(page).getByRole("button", { name }).click();
}

function toolIn(worktree: string, path: string): string {
  return readFileSync(join(worktree, path), "utf8");
}

test("/improve-tools reads what failed, runs the tool it changed without a question, and keeps the changes once they are answered for", async () => {
  test.setTimeout(180_000);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { root } = await repoWithExample(app, page);
    const run = await launch(app, page, { root, asks: true });
    const { worktree, say } = run;

    await expect(say("tool run clients/find --name nova")).resolves.toEqual({
      code: "1",
      out: "",
      err: "no client\nclients/find failed with exit code 1.",
    });
    await say('friction "clients/find never says it wants the exact name"');
    const read = await say("tool runs --failed --since 7d");
    expect(read.code).toBe("0");
    expect(read.out).toContain("1 failed run since");
    expect(read.out).toContain('given: name="nova"');
    expect(read.out).toContain("no client");
    expect(read.out).toContain("never says it wants the exact name");

    put(worktree, FIND_FILE, FIND_FIXED);
    await expect(say("tool run clients/find --name nova")).resolves.toEqual({
      code: "0",
      out: "Give the exact name, such as Nova Films, not nova",
      err: "",
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await recordChanges(page, run, SUMMARY);

    await expectAsked(page);
    await scanBothThemes(page);
    await shots(app, page, "04-keep-question");
    await answer(page, "Keep");

    await expect(flowStrip(page)).toContainText("Step 5 of 6", {
      timeout: SLOW_MS,
    });
    await expectTerminalText(page, "fake claude", { timeout: SLOW_MS });
    await endStep(page);
    await expect(flowStrip(page)).toContainText("Done", { timeout: SLOW_MS });
    expect(toolIn(worktree, FIND_FILE)).toBe(FIND_FIXED);
    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: /^Flow \//u })
      .getByRole("link")
      .first()
      .click();
    await expect(
      page.getByRole("region", { name: "Flow run", exact: true }),
    ).toContainText("Done");
    await shots(app, page, "05-done");
  });
});

test("Drop them puts the tools back as they were, and the next /improve-tools starts from there", async () => {
  test.setTimeout(180_000);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { root } = await repoWithExample(app, page);
    const dropped = await launch(app, page, { root, asks: true });
    put(dropped.worktree, FIND_FILE, FIND_FIXED);
    put(dropped.worktree, SEARCH_FILE, SEARCH);
    await recordChanges(page, dropped, SUMMARY);
    await expectAsked(page);
    await answer(page, "Drop them");
    await expect(flowStrip(page)).toContainText("Done", { timeout: SLOW_MS });
    expect(toolIn(dropped.worktree, FIND_FILE)).toBe(FIND);
    expect(existsSync(join(dropped.worktree, SEARCH_FILE))).toBe(false);
    await shots(app, page, "06-dropped");

    const kept = await launch(app, page, { root, asks: false });
    expect(toolIn(kept.worktree, FIND_FILE)).toBe(FIND);
    put(kept.worktree, FIND_FILE, FIND_FIXED);
    await recordChanges(page, kept, SUMMARY);
    await expectAsked(page);
    await answer(page, "Keep");
    await expect(flowStrip(page)).toContainText("Step 5 of 6", {
      timeout: SLOW_MS,
    });
    expect(toolIn(kept.worktree, FIND_FILE)).toBe(FIND_FIXED);
  });
});

test("a week with nothing to change ends /improve-tools with no question", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { root } = await repoWithExample(app, page);
    const run = await launch(app, page, { root, asks: true });
    await expect(run.say("tool runs --failed --since 7d")).resolves.toEqual({
      code: "0",
      out: expect.stringMatching(
        /^No failed run since .*\nNo friction noted since then\.$/u,
      ),
      err: "",
    });
    await recordChanges(page, run, "Nothing changed this week.");

    await expect(flowStrip(page)).toContainText("Done", { timeout: SLOW_MS });
    await expect(page.getByText(KEEP_QUESTION)).toHaveCount(0);
  });
});

test("New flow adds /improve-tools to the repository as files of its own, once", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await openExample(page);
    const example = page.getByRole("region", { name: "/improve-tools" });
    await expect(example.getByRole("listitem")).toHaveText(FILES);
    await shots(app, page, "01-example");
    await example.getByRole("button", { name: "Add to platform" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "/improve-tools" }),
    ).toBeVisible();
    await expect(page.getByText("Keep these changes?")).toBeVisible();
    await expect(page.getByText("Trusts its tools")).toBeVisible();
    expect(readFileSync(join(platform.root, FLOW_FILE), "utf8")).toContain(
      "trust-tools: true",
    );
    await shots(app, page, "02-flow");

    await openExample(page);
    await expect(
      page.getByText("platform already has a flow named /improve-tools."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add to platform" }),
    ).toBeDisabled();
    await shots(app, page, "03-already-there");
  });
});
