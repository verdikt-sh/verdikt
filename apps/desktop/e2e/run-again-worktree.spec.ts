import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
  claudeCallingTools,
  declareNotes,
  writeNotesServer,
} from "./mcp-notes.js";
import {
  addGitRepository,
  openNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { sessionTerminal } from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const NOT_CHANGED = "The flow has not changed since this run";
const OF_THE_WORKTREE = "New version read from the worktree of this task";

const SHIP = `description: Build, check, then publish
steps:
  - run: ./scripts/build.sh
    id: build
  - run: ./scripts/check.sh
    id: check
  - run: ./scripts/publish.sh
    id: publish
`;

const SHIP_WITH_ONE_MORE = `${SHIP}  - run: ./scripts/build.sh
    id: again
`;

const SHIP_FILE = ".verdikt/flows/ship.yaml";
const CHECK_FILE = "scripts/check.sh";

const READ = `description: Read the notes
steps:
  - skill: read-notes
    mcp: [notes]
`;

const SKILL_FILE = ".claude/skills/read-notes/SKILL.md";
const SERVER_FILE = "tools/notes.mjs";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function says(text: string): string {
  return `#!/bin/sh\necho "${text}"\n`;
}

function pushAll(root: string, message: string): void {
  commitAll(root, message);
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
}

function repoWithShip(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  put(platform.root, SHIP_FILE, SHIP);
  put(platform.root, "scripts/build.sh", says("built once"));
  put(platform.root, CHECK_FILE, says("checked once"));
  put(platform.root, "scripts/publish.sh", says("published once"));
  pushAll(platform.root, "add the ship flow");
  return platform;
}

function repoWithReadNotes(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  put(platform.root, ".verdikt/flows/read.yaml", READ);
  put(platform.root, SKILL_FILE, "Read the notes.\n");
  writeNotesServer(join(platform.root, SERVER_FILE), "the first notes");
  declareNotes(platform.root, { script: `./${SERVER_FILE}`, owner: "repo" });
  pushAll(platform.root, "add the read flow");
  return platform;
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function modifiedItem(page: Page): Locator {
  return page.getByRole("menuitem", {
    name: /^Run again with the modified flow/u,
  });
}

function runRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 2, name });
}

async function openStepMenu(page: Page): Promise<void> {
  await flowStrip(page).getByRole("button", { name: "Flow actions" }).click();
}

async function openRowMenu(page: Page): Promise<void> {
  await runRow(page, /^Flow \//u)
    .getByText(/^Flow \//u)
    .click({ button: "right" });
}

async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(modifiedItem(page)).toHaveCount(0);
}

async function expectGreyed(page: Page): Promise<void> {
  await openStepMenu(page);
  await expect(modifiedItem(page)).toContainText(NOT_CHANGED);
  await expect(modifiedItem(page)).toBeDisabled();
  await closeMenu(page);
}

async function expectClickable(page: Page): Promise<void> {
  await openStepMenu(page);
  await expect(modifiedItem(page)).toBeEnabled();
  await expect(modifiedItem(page)).not.toContainText(NOT_CHANGED);
  await closeMenu(page);
}

async function expectWhole(page: Page): Promise<void> {
  const cut = await modifiedItem(page).evaluate(
    (item) => item.scrollWidth > item.clientWidth,
  );
  expect(cut).toBe(false);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(async () => {
    await Promise.allSettled(
      document.getAnimations().map((animation) => animation.finished),
    );
  });
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function resize(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
}

async function shotEverywhere(
  app: ElectronApplication,
  page: Page,
  name: string,
): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await shot(page, `${name}-${scheme}`);
  }
  await resize(app, { width: 800, height: 600 });
  await shot(page, `${name}-narrow`);
  await resize(app, { width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
}

async function launch(
  app: ElectronApplication,
  page: Page,
  { root, text, asks }: { root: string; text: string; asks: boolean },
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
  if (asks) {
    await page.getByRole("button", { name: "Trust and start" }).click();
  }
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/(?:runs|sessions)\//u);
  const taskId = /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(root, taskId);
      return worktree;
    })
    .not.toBe("");
  return worktree;
}

test("a run is offered again with the modified flow only when the worktree of its task changed it, then keeps the steps before the change", async () => {
  const platform = repoWithShip();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await resize(app, { width: 1280, height: 800 });
    const worktree = await launch(app, page, {
      root: platform.root,
      text: "/ship the login",
      asks: true,
    });
    await expect(flowStrip(page)).toContainText("Done");

    await openStepMenu(page);
    await expect(modifiedItem(page)).toContainText(NOT_CHANGED);
    await expect(modifiedItem(page)).toBeDisabled();
    await scanBothThemes(page);
    await expectWhole(page);
    await shotEverywhere(app, page, "greyed-step");
    await closeMenu(page);
    await openRowMenu(page);
    await expect(modifiedItem(page)).toContainText(NOT_CHANGED);
    await expect(modifiedItem(page)).toBeDisabled();
    await scanBothThemes(page);
    await expectWhole(page);
    await shotEverywhere(app, page, "greyed-sidebar");
    await closeMenu(page);

    put(platform.root, CHECK_FILE, says("checked on main"));
    put(platform.root, SHIP_FILE, SHIP_WITH_ONE_MORE);
    await expectGreyed(page);
    pushAll(platform.root, "change the flow on main");
    await expectGreyed(page);

    const start = git(worktree, "rev-parse", "HEAD").trim();
    put(worktree, SHIP_FILE, SHIP_WITH_ONE_MORE);
    await expectClickable(page);
    commitAll(worktree, "one more step");
    await expectClickable(page);
    git(worktree, "reset", "--hard", "--quiet", start);
    await expectGreyed(page);

    put(worktree, CHECK_FILE, says("checked twice"));
    await openRowMenu(page);
    await expect(modifiedItem(page)).toBeEnabled();
    await shotEverywhere(app, page, "clickable-sidebar");
    await closeMenu(page);
    await openStepMenu(page);
    await expect(modifiedItem(page)).toBeEnabled();
    await shotEverywhere(app, page, "clickable-step");
    await modifiedItem(page).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(OF_THE_WORKTREE);
    await expect(dialog.getByText("Run from")).toHaveCount(0);
    await expect(dialog.getByRole("listitem")).toHaveText([
      /build.*kept/u,
      /check.*runs again/u,
      /publish.*runs again/u,
    ]);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await scanBothThemes(page);
    await shotEverywhere(app, page, "dialog-script");
    await dialog.getByRole("button", { name: "Start run 2" }).click();
    await expect(dialog).toContainText("checked twice");
    await shotEverywhere(app, page, "trust-script");
    await page.getByRole("button", { name: "Trust and start" }).click();

    await expect(page).toHaveURL(/\/steps\/\d+$/u);
    await expect(runRow(page, /run 2/u)).toBeVisible();
    await expect(flowStrip(page)).toContainText("Done");
    await shotEverywhere(app, page, "run-2");
    await page.goto(page.url().replace(/\/steps\/\d+$/u, "/steps/1"));
    await expect(stepArea(page)).toContainText("checked twice");
    await expectGreyed(page);
    expect(readFileSync(join(worktree, CHECK_FILE), "utf8")).toBe(
      says("checked twice"),
    );
  });
});

test("a skill and an MCP server changed in the worktree let the modified flow run again, and put back they do not", async () => {
  const platform = repoWithReadNotes();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const worktree = await launch(app, page, {
        root: platform.root,
        text: "/read the login",
        asks: true,
      });
      await expectTerminalText(page, "notes answered: repo read");
      await comeBackToTheApp(page);
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await typeHook(page, "Stop", { last_assistant_message: "All read." });
      await expect(flowStrip(page)).toContainText("Done");
      await expectGreyed(page);

      for (const [path, changed] of [
        [SKILL_FILE, "Read the notes twice.\n"],
        [SERVER_FILE, "process.exit(0);\n"],
        [
          ".verdikt/mcp.yaml",
          `servers:\n  notes:\n    command: node\n    args: ["./${SERVER_FILE}"]\n`,
        ],
      ] as const) {
        const before = readFileSync(join(worktree, path), "utf8");
        put(worktree, path, changed);
        await expectClickable(page);
        put(worktree, path, before);
        await expectGreyed(page);
      }

      put(worktree, SKILL_FILE, "Read the notes twice.\n");
      await openStepMenu(page);
      await modifiedItem(page).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(OF_THE_WORKTREE);
      await expect(dialog.getByRole("listitem")).toContainText("runs again");
      await shotEverywhere(app, page, "dialog-skill");
      await dialog.getByRole("button", { name: "Start run 2" }).click();
      await expect(runRow(page, /run 2/u)).toBeVisible();
      await expectTerminalText(page, "notes answered: repo read");
    },
    { env: claudeCallingTools() },
  );
});

test("a personal flow is read again at home, and the worktree has no say in it", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = join(await homeOf(app), ".verdikt");
    put(
      home,
      "flows/mine.yaml",
      "steps:\n  - run: ./scripts/hi.sh\n    id: hi\n",
    );
    put(home, "scripts/hi.sh", says("hi once"));
    const worktree = await launch(app, page, {
      root: platform.root,
      text: "/mine",
      asks: false,
    });
    await expect(flowStrip(page)).toContainText("Done");
    await expectGreyed(page);
    put(worktree, "scripts/hi.sh", says("not mine"));
    await expectGreyed(page);
    rmSync(join(worktree, "scripts/hi.sh"));

    put(home, "scripts/hi.sh", says("hi twice"));
    await openStepMenu(page);
    await expect(modifiedItem(page)).toBeEnabled();
    await modifiedItem(page).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      "New version read from your personal flow",
    );
    await expect(dialog).not.toContainText("worktree of this task");
    await dialog.getByRole("button", { name: "Start run 2" }).click();
    await expect(stepArea(page)).toContainText("hi twice");
  });
});

test("the local changes of a flow show a script as text, then the flow in the view it had", async () => {
  const platform = repoWithShip();
  put(platform.root, SHIP_FILE, SHIP_WITH_ONE_MORE);
  put(platform.root, CHECK_FILE, says("checked twice"));
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    await page.getByRole("link", { name: "/ship" }).click();
    const card = page.getByRole("region", { name: "Local changes" });
    const files = card.getByRole("group", { name: "Files" });
    const graph = card.getByRole("button", { name: "Graph" });
    const script = files.getByRole("button", { name: /check\.sh/u });
    const flow = files.getByRole("button", { name: /ship\.yaml/u });
    const changes = card.getByRole("note", { name: "What changed" });

    await expect(graph).toHaveAttribute("aria-current", "page");
    await expect(changes).toHaveText("1 step added");
    await expect(card).not.toContainText("dimmed");
    await changes.scrollIntoViewIfNeeded();
    await scanBothThemes(page);
    await shotEverywhere(app, page, "local-changes-graph");

    await script.click();
    await expect(graph).toHaveCount(0);
    await expect(card).toContainText("checked twice");
    await scanBothThemes(page);
    await shotEverywhere(app, page, "local-changes-script");

    await flow.click();
    await expect(changes).toBeVisible();
    await card.getByRole("button", { name: "Text diff" }).click();
    await script.click();
    await flow.click();
    await expect(
      card.getByRole("button", { name: "Text diff" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(changes).toHaveCount(0);
  });
});
