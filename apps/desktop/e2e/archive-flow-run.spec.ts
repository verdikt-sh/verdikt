import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { worktreeOnceAdded } from "./created-task.js";
import { git } from "./git-repo.js";
import { type TestHome, withApp } from "./launch-app.js";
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
import { SEED_DATABASE } from "./seed-tasks.js";
import { reopenApp } from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  sessionTerminal,
} from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { resize, shots } from "./shots.js";
import { expectTerminalText } from "./terminal-screen.js";

const FLOWS = {
  pick: `description: Try each way, then keep one
version: 2
steps:
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
  - run: ./scripts/after.sh
    id: after
`,
  lanes: `description: Build two ways side by side, then keep one
version: 2
steps:
  - run: ./scripts/lane.sh
    id: parts
    workspace: own
    foreach: |
      api
      ui
  - choose: \${{ steps.parts.outputs }}
    id: pick
    ask: Which part goes on?
    merge: winner
  - run: ./scripts/after.sh
    id: after
`,
  asked: `description: Ask, then approve
steps:
  - ask: Who reviews?
    id: ask
    fields: { reviewer: { type: text, label: Reviewer } }
  - run: ./scripts/after.sh
    id: after
    confirm: true
`,
  outer: `description: Ask from a sub-flow
steps:
  - flow: asked
    id: inner
`,
  slow: `description: Wait, then go on
steps:
  - run: ./scripts/wait.sh
    id: slow
  - run: ./scripts/after.sh
    id: after
`,
  agent: `description: Research, then go on
steps:
  - skill: research
    then: goes-on
  - run: ./scripts/after.sh
    id: after
`,
} as const;

const TRY = `#!/bin/sh
echo "$VERDIKT_VARIANT" > app.ts
echo "# How $VERDIKT_VARIANT did it" > "$VERDIKT_ARTIFACTS_DIR/summary.md"
"$VERDIKT_COMMAND" output note=tried
`;

type Place = { home: TestHome; root: string; gate: string };

type Started = { taskId: string; worktree: string };

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.setTimeout(240_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function waiting(name: string, gate: string): string {
  return `#!/bin/sh
echo "$$" >> "$HOME/${name}-pids"
echo "waiting"
echo "$VERDIKT_VARIANT" > "part-$VERDIKT_VARIANT.txt"
while [ ! -f '${gate}' ]; do sleep 0.1; done
[ -z "$VERDIKT_VARIANT" ] || "$VERDIKT_COMMAND" output note=built
echo "went through"
`;
}

function preparePlace(): Place {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const skill = join(platform.root, ".claude", "skills", "research");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Do the research.\n");
  writeFileSync(join(platform.root, "app.ts"), "start\n");
  commitAll(platform.root, "add a skill");
  const home = prepareTestHome();
  homes.push(home.home);
  const gate = join(dirname(platform.root), "may-end");
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  for (const [name, body] of [
    ["try.sh", TRY],
    ["wait.sh", waiting("slow", gate)],
    ["lane.sh", waiting("lane", gate)],
    [
      "after.sh",
      '#!/bin/sh\necho after >> "$HOME/after-pids"\necho "after ran with $(cat app.ts) $(ls part-*.txt 2>/dev/null)"\n',
    ],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
  return { home, root: platform.root, gate };
}

function playsOf({ home }: Place, script: "slow" | "lane" | "after"): string[] {
  const file = join(home.home, `${script}-pids`);
  return existsSync(file)
    ? readFileSync(file, "utf8").trimEnd().split("\n")
    : [];
}

function alive(pid: string): boolean {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

function lanesOf({ root }: Place): string[] {
  return git(root, "worktree", "list")
    .split("\n")
    .filter((line) => line.includes(".lanes"))
    .map((line) => line.split(" ")[0] ?? "");
}

function taskRow(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 });
}

function stepRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { name });
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function askCard(page: Page): Locator {
  return page.getByRole("form", { name: "Answer the step" });
}

function stoppedBanner(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: /^Step/u });
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function started(
  app: ElectronApplication,
  page: Page,
  { place, flow }: { place: Place; flow: keyof typeof FLOWS },
): Promise<Started> {
  await resize(app, 1280);
  await openNewTask(app, page);
  await addGitRepository(app, page, place.root);
  await prompt(page).fill(`/${flow}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/(?:runs|sessions)\//u);
  const taskId = /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
  let worktree = "";
  await expect
    .poll(() => {
      worktree = worktreeOnceAdded(place.root, taskId);
      return worktree;
    })
    .not.toBe("");
  return { taskId, worktree };
}

async function archiveAsked(page: Page): Promise<Locator> {
  await taskRow(page).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  return page.getByRole("dialog");
}

async function archived(page: Page): Promise<void> {
  const dialog = await archiveAsked(page);
  await dialog.getByRole("button", { name: /^Archive/u }).click();
  await expect(taskRow(page)).toHaveCount(0);
}

async function undone(page: Page): Promise<void> {
  await toast(page, "Task archived")
    .getByRole("button", { name: "Undo" })
    .click();
  await expectRestored(page);
}

async function restoredFromArchived(
  page: Page,
  { worktree }: Started,
): Promise<void> {
  await expect
    .poll(() => existsSync(worktree), { timeout: 60_000 })
    .toBe(false);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await page
    .getByRole("list", { name: "Archived" })
    .getByRole("listitem")
    .getByRole("button", { name: "Restore" })
    .click();
  await expectRestored(page);
}

async function expectRestored(page: Page): Promise<void> {
  const told = toast(page, "Task restored");
  await expect(told).toContainText("Worktree back at", { timeout: 60_000 });
  await expect(page.getByText(/still running/iu)).toHaveCount(0);
  await told.getByRole("button", { name: "Dismiss" }).click();
  await expect(told).toHaveCount(0);
}

function notArchivedIn(database: string): number {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return db.prepare("select id from task where archived_at is null").all()
      .length;
  } finally {
    db.close();
  }
}

async function closedInBetween<T>(
  { home }: Place,
  {
    before,
    after,
    env = {},
  }: {
    before: (page: Page, app: ElectronApplication) => Promise<T>;
    after: (made: T, page: Page, app: ElectronApplication) => Promise<void>;
    env?: Record<string, string>;
  },
): Promise<void> {
  const userData = test.info().outputPath("user-data");
  const made = await withApp(
    userData,
    async (app) => {
      const kept = await before(await app.firstWindow(), app);
      await expect
        .poll(() => notArchivedIn(join(userData, SEED_DATABASE)))
        .toBe(0);
      return kept;
    },
    { home, env },
  );
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await resize(app, 1280);
      await expect(taskRow(page)).toHaveCount(0);
      await after(made, page, app);
    },
    { home, env },
  );
}

async function openStep(page: Page, name: RegExp): Promise<void> {
  await stepRow(page, name).getByRole("link").first().click();
}

async function expectFlowDone(page: Page, place: Place): Promise<void> {
  await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
  expect(playsOf(place, "after")).toEqual(["after"]);
}

test("a choice between variants comes back with its variants and what they wrote, after Undo, after the app was closed, and the flow goes on to its end", async () => {
  const place = preparePlace();
  const expectSameChoice = async (page: Page): Promise<void> => {
    await expect(choiceCard(page)).toContainText("Which one goes on?");
    for (const label of ["careful", "terse"]) {
      const box = choiceCard(page).getByRole("group", {
        name: `Variant ${label}`,
      });
      await expect(box).toContainText("1 file +1 −1");
      await expect(box).toContainText("summary.md");
      await expect(
        choiceCard(page).getByRole("radio", { name: label }),
      ).toBeEnabled();
    }
  };
  await closedInBetween(place, {
    before: async (page, app) => {
      const made = await started(app, page, { place, flow: "pick" });
      await expectSameChoice(page);
      await shots(app, page, "01-before-archive");
      const dialog = await archiveAsked(page);
      await expect(dialog).toContainText(
        "The flow pick is not finished: what it runs is stopped. Restore the task to go on with it.",
      );
      await shots(app, page, "02-archive-dialog");
      await dialog.getByRole("button", { name: /^Archive/u }).click();
      await expect(taskRow(page)).toHaveCount(0);

      await undone(page);
      await openStep(page, /^pick/u);
      await expectSameChoice(page);
      await scanBothThemes(page);
      await shots(app, page, "04-after-undo-question");

      await archived(page);
      return made;
    },
    after: async (task, page, app) => {
      await restoredFromArchived(page, task);
      await openStep(page, /^pick/u);
      await expectSameChoice(page);
      await shots(app, page, "05-after-restore-question");
      expect(playsOf(place, "after")).toEqual([]);

      await choiceCard(page).getByRole("radio", { name: "terse" }).check();
      await choiceCard(page)
        .getByRole("button", { name: "Keep terse" })
        .click();
      await expectFlowDone(page, place);
      expect(readFileSync(join(task.worktree, "app.ts"), "utf8")).toBe(
        "terse\n",
      );
      await openStep(page, /^after/u);
      await expect(stepArea(page)).toContainText("after ran with terse");
      await shots(app, page, "06-answered-finished");
    },
  });
});

for (const flow of ["asked", "outer"] as const) {
  test(`the question of ${flow === "asked" ? "a flow" : "a sub-flow"} and its approval come back, and answering them ends the run`, async () => {
    const place = preparePlace();
    await closedInBetween(place, {
      before: async (page, app) => {
        const task = await started(app, page, { place, flow });
        if (flow === "outer") await openStep(page, /^ask/u);
        await expect(askCard(page)).toContainText("Who reviews?");

        await archived(page);
        await undone(page);
        await openStep(page, /^ask/u);
        await expect(askCard(page)).toContainText("Who reviews?");
        await shots(app, page, `${flow}-question`);
        await askCard(page)
          .getByRole("textbox", { name: "Reviewer" })
          .fill("ana");
        await askCard(page).getByRole("button", { name: "Continue" }).click();
        await expect(
          page.getByRole("button", { name: "Approve" }),
        ).toBeVisible();

        await archived(page);
        return task;
      },
      after: async (task, page, app) => {
        await restoredFromArchived(page, task);
        expect(playsOf(place, "after")).toEqual([]);
        await openStep(page, /^after/u);
        await shots(app, page, `${flow}-approval`);
        await page.getByRole("button", { name: "Approve" }).click();
        await expectFlowDone(page, place);
      },
    });
  });
}

test("a script cut by the archive is stopped, starts nothing once back, and Retry takes the run to its end", async () => {
  const place = preparePlace();
  await closedInBetween(place, {
    before: async (page, app) => {
      const task = await started(app, page, { place, flow: "slow" });
      await expect.poll(() => playsOf(place, "slow")).toHaveLength(1);
      await expect(stepArea(page)).toContainText("waiting");

      const [first = ""] = playsOf(place, "slow");
      await archived(page);
      await expect.poll(() => alive(first)).toBe(false);
      await undone(page);
      await openStep(page, /^slow/u);
      await expect(stoppedBanner(page)).toContainText(/was stopped/u);
      await expect(
        stoppedBanner(page).getByRole("button", { name: "Skip" }),
      ).toBeVisible();
      await scanBothThemes(page);
      await shots(app, page, "script-after-undo");
      expect(playsOf(place, "slow")).toEqual([first]);

      await stoppedBanner(page).getByRole("button", { name: "Retry" }).click();
      await expect.poll(() => playsOf(place, "slow")).toHaveLength(2);
      const second = playsOf(place, "slow").at(1) ?? "";
      await archived(page);
      await expect.poll(() => alive(second)).toBe(false);
      return task;
    },
    after: async (task, page) => {
      await restoredFromArchived(page, task);
      await openStep(page, /^slow/u);
      expect(playsOf(place, "slow")).toHaveLength(2);
      writeFileSync(place.gate, "");
      await stoppedBanner(page).getByRole("button", { name: "Retry" }).click();
      await expectFlowDone(page, place);
    },
  });
});

test("a session cut by the archive opens its conversation again and waits, and Continue takes the run to its end", async () => {
  const place = preparePlace();
  await closedInBetween(place, {
    before: async (page, app) => {
      const task = await started(app, page, { place, flow: "agent" });
      const conversation = argumentAfter(
        (await nextClaudeStart(0)).args,
        "--session-id",
      );
      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await typeHook(page, "UserPromptSubmit");
      const resumes = (): string[][] =>
        claudeStarts()
          .map(({ args }) => args)
          .filter((args) => argumentAfter(args, "--resume") === conversation);

      await archived(page);
      await undone(page);
      await expect(stoppedBanner(page)).toContainText(/was stopped/u);
      for (const action of ["Continue", "Retry", "Skip"]) {
        await expect(
          stoppedBanner(page).getByRole("button", { name: action }),
        ).toBeVisible();
      }
      await expect.poll(() => resumes().length).toBe(1);
      expect(resumes()[0]?.at(-1)).not.toMatch(/research/u);
      await scanBothThemes(page);
      await shots(app, page, "claude-working-2-after-undo");

      await archived(page);
      return task;
    },
    after: async (task, page) => {
      await restoredFromArchived(page, task);
      await stoppedBanner(page)
        .getByRole("button", { name: "Continue" })
        .click();
      await expect(stoppedBanner(page)).toHaveCount(0);
      await expectTerminalText(page, "fake claude");
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await page.keyboard.type(
        `hook Stop ${JSON.stringify({ last_assistant_message: "Done.\n\n<verdikt-step-done/>" })}`,
      );
      await page.keyboard.press("Enter");
      await expect.poll(() => playsOf(place, "after")).toEqual(["after"]);
      await openStep(page, /^after/u);
      await expectFlowDone(page, place);
    },
    env: { FAKE_AGENT_CONVERSATION: "keep" },
  });
});

test("a paused run comes back paused, and Resume takes it to its end", async () => {
  const place = preparePlace();
  await closedInBetween(place, {
    before: async (page, app) => {
      const task = await started(app, page, { place, flow: "slow" });
      await expect(stepArea(page)).toContainText("waiting");
      await flowStrip(page)
        .getByRole("button", { name: "Flow actions" })
        .click();
      await page.getByRole("menuitem", { name: /^Pause/u }).click();
      writeFileSync(place.gate, "");
      await expect(page.getByText("The flow is paused")).toBeVisible();

      await archived(page);
      await undone(page);
      await openStep(page, /^slow/u);
      await expect(page.getByText("The flow is paused")).toBeVisible();
      await shots(app, page, "paused-after-undo");
      await archived(page);
      return task;
    },
    after: async (task, page) => {
      await restoredFromArchived(page, task);
      await openStep(page, /^slow/u);
      await expect(page.getByText("The flow is paused")).toBeVisible();
      expect(playsOf(place, "after")).toEqual([]);

      await page.getByRole("button", { name: "Resume" }).first().click();
      await expectFlowDone(page, place);
      expect(playsOf(place, "slow")).toHaveLength(1);
    },
  });
});

test("the lane worktrees of a run go with its task and come back with their files, cut or waiting for a choice", async () => {
  const place = preparePlace();
  await closedInBetween(place, {
    before: async (page, app) => {
      const task = await started(app, page, { place, flow: "lanes" });
      await expect.poll(() => playsOf(place, "lane")).toHaveLength(2);
      const lanes = lanesOf(place);
      expect(lanes).toHaveLength(2);
      const cut = playsOf(place, "lane");

      await archived(page);
      await expect
        .poll(() => existsSync(task.worktree), { timeout: 60_000 })
        .toBe(false);
      expect(cut.map(alive)).toEqual([false, false]);
      expect(lanesOf(place)).toEqual([]);
      await undone(page);
      expect(lanesOf(place)).toEqual(lanes);
      expect(playsOf(place, "lane")).toEqual(cut);
      await shots(app, page, "lanes-after-undo");

      writeFileSync(place.gate, "");
      await openStep(page, /^api,/u);
      await expect(stoppedBanner(page)).toContainText(
        "Retry runs api and ui again",
      );
      await shots(app, page, "lanes-stopped-step");
      await stoppedBanner(page).getByRole("button", { name: "Retry" }).click();
      await expect.poll(() => playsOf(place, "lane")).toHaveLength(4);
      await openStep(page, /^pick/u);
      await expect(choiceCard(page)).toContainText("Which part goes on?");

      await archived(page);
      return { task, lanes };
    },
    after: async ({ task, lanes }, page, app) => {
      await restoredFromArchived(page, task);
      expect(lanesOf(place)).toEqual(lanes);
      expect(readFileSync(join(lanes[0] ?? "", "part-api.txt"), "utf8")).toBe(
        "api\n",
      );
      await openStep(page, /^pick/u);
      await shots(app, page, "lanes-choice-after-restore");
      await choiceCard(page).getByRole("radio", { name: "api" }).check();
      await choiceCard(page).getByRole("button", { name: "Keep api" }).click();
      await expectFlowDone(page, place);
      expect(existsSync(join(task.worktree, "part-api.txt"))).toBe(true);
      expect(existsSync(join(task.worktree, "part-ui.txt"))).toBe(false);
      await expect.poll(() => lanesOf(place)).toEqual([]);
    },
  });
});
