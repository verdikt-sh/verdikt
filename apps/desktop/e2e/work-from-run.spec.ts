import { rmSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  openTaskView,
  openTaskWork,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  filesIn,
  flowStrip,
  type Launched,
  launched,
  openAgain,
  put,
  type Remote,
  runRow,
  shots,
  startedAgain,
} from "./run-again-task.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
  taskShell,
} from "./script-tasks.js";
import { sessionTerminal } from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const SHIP = `description: Plan, then code
steps:
  - run: ./scripts/plan.sh
    id: plan
  - run: ./scripts/code.sh
    id: code
`;

const COMPARE = `description: Try each way, then keep one
version: 2
steps:
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which version do you keep?
  - run: ./scripts/after.sh
    id: after
`;

const PARTS = `description: Build two parts side by side, then merge them
version: 2
steps:
  - run: ./scripts/part.sh
    id: parts
    workspace: own
    foreach: |
      api
      ui
  - merge: all
    id: join
  - run: ./scripts/after.sh
    id: after
`;

const JUDGED = `description: Plan, then judge
steps:
  - run: ./scripts/plan.sh
    id: plan
  - skill: judge
`;

const HEADER = `#!/bin/sh
set -e
folder=$(ls -d .verdikt/tasks/*/ | head -1)
save() { git -c user.name=Test -c user.email=test@verdikt.invalid -c commit.gpgsign=false commit --quiet -m "$1"; }
`;

const PLAN_SCRIPT = `${HEADER}
echo planned > plan.txt
git add plan.txt
save plan
echo "the plan" > "$folder/plan.md"
`;

const LOG_SCRIPT = `${HEADER}
echo "coded by VERSION" > code.txt
echo "report of VERSION" > "$folder/report.md"
echo "played after $(cat plan.txt)" > played.txt
`;

function codeScript(version: string, commits: boolean): string {
  return [
    LOG_SCRIPT.replaceAll("VERSION", version),
    commits ? `git add code.txt\nsave "code ${version}"\n` : "",
  ].join("");
}

const TRY_SCRIPT = `#!/bin/sh
echo "$VERDIKT_VARIANT" > app.ts
echo "$VERDIKT_VARIANT" > "$VERDIKT_VARIANT.txt"
`;

const LEFT_BY_HAND = {
  "hand.txt": "mine\n",
  "notes/été à la mer.txt": "du soleil\n",
  "README.md": "read me\nchanged by hand\n",
};

const OF_ANOTHER_RUN = /variants\/_run@|\.verdikt\/runs\//u;

const scratch: ScriptRepo[] = [];

test.setTimeout(300_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithFlows({ commits }: { commits: boolean }): Remote {
  const made = repoWithoutLaunch();
  scratch.push(made);
  const origin = join(dirname(made.root), "origin.git");
  git(dirname(made.root), "init", "--bare", "--quiet", origin);
  put(made.root, {
    "README.md": "read me\n",
    "app.ts": "start\n",
    "old.txt": "to be deleted\n",
    ".verdikt/flows/ship.yaml": SHIP,
    ".verdikt/flows/compare.yaml": COMPARE,
    ".verdikt/flows/parts.yaml": PARTS,
    ".verdikt/flows/judged.yaml": JUDGED,
    ".claude/skills/judge/SKILL.md": "Judge the plan.\n",
    "scripts/plan.sh": PLAN_SCRIPT,
    "scripts/code.sh": codeScript("one", commits),
    "scripts/try.sh": TRY_SCRIPT,
    "scripts/part.sh":
      '#!/bin/sh\necho "$VERDIKT_VARIANT" > "$VERDIKT_VARIANT.txt"\n',
    "scripts/after.sh": "#!/bin/sh\necho after >> after.txt\n",
  });
  commitAll(made.root, "add the flows");
  git(made.root, "remote", "add", "origin", origin);
  git(made.root, "push", "--quiet", "-u", "origin", "main");
  return { root: made.root, origin };
}

function codeNow({ worktree }: Launched) {
  const files = Object.entries(filesIn(worktree)).filter(
    ([path]) => !OF_ANOTHER_RUN.test(path),
  );
  return {
    files: Object.fromEntries(files),
    branch: branchOf(worktree),
    head: git(worktree, "rev-parse", "HEAD"),
    index: git(worktree, "ls-files", "--stage"),
    status: git(worktree, "status", "--porcelain", "--untracked-files=all")
      .split("\n")
      .filter((line) => !OF_ANOTHER_RUN.test(line)),
  };
}

function branchOf(worktree: string): string {
  return git(worktree, "branch", "--show-current");
}

function runItem(page: Page, name: string): Locator {
  return page
    .getByRole("main")
    .getByRole("region", { name: "Runs" })
    .getByRole("listitem", { name, exact: true });
}

function runNames(page: Page): Promise<(string | null)[]> {
  return page
    .getByRole("main")
    .getByRole("region", { name: "Runs" })
    .getByRole("listitem")
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label")));
}

async function done(page: Page): Promise<void> {
  await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
}

async function askWorkFrom(
  page: Page,
  taskId: string,
  name: string,
): Promise<Locator> {
  await openTaskView(page, taskId);
  await runItem(page, name)
    .getByRole("button", { name: `Actions of ${name}` })
    .click();
  await page.getByRole("menuitem", { name: `Work from ${name}…` }).click();
  const dialog = page.getByRole("dialog", { name: `Work from ${name}?` });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function workFrom(
  page: Page,
  taskId: string,
  name: string,
): Promise<void> {
  const dialog = await askWorkFrom(page, taskId, name);
  await dialog.getByRole("button", { name: `Work from ${name}` }).click();
  await expect(dialog).toBeHidden();
  await expect(runItem(page, name)).toContainText("in the worktree");
}

async function askRestart(
  page: Page,
  { flow, step }: { flow: string; step: string },
): Promise<Locator> {
  await flowStrip(page).getByRole("button", { name: "Flow actions" }).click();
  await page.getByRole("menuitem", { name: "Restart from step…" }).hover();
  await page
    .getByRole("menuitem", { name: new RegExp(`^\\d\\. ${step}$`, "u") })
    .click();
  const dialog = page.getByRole("dialog", {
    name: `Restart /${flow} from ${step}?`,
  });
  await expect(dialog).toContainText(/The files go back|kept no copy/u);
  return dialog;
}

async function restart(dialog: Locator, step: string): Promise<void> {
  await dialog.getByRole("button", { name: `Restart from ${step}` }).click();
  await expect(dialog).toBeHidden();
}

async function openStepOfRun2(page: Page, step: string): Promise<void> {
  const row = runRow(page, /run 2/u);
  if ((await row.getAttribute("aria-expanded")) !== "true") {
    await row.getByText(/^Flow \//u).click();
  }
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 3, name: new RegExp(`^${step}\\b`, "u") })
    .last()
    .getByRole("link")
    .click();
  await expect(flowStrip(page)).toBeVisible();
}

async function twoRuns(
  app: ElectronApplication,
  page: Page,
): Promise<{ task: Launched; first: object; second: object }> {
  const task = await launched(app, page, {
    remote: repoWithFlows({ commits: true }),
    text: "/ship the login",
  });
  await done(page);
  put(task.worktree, LEFT_BY_HAND);
  rmSync(join(task.worktree, "old.txt"));
  put(task.worktree, { "scripts/code.sh": codeScript("two", true) });
  const first = codeNow(task);
  await openAgain(page);
  await startedAgain(page, { number: 2, trusting: true });
  await done(page);
  put(task.worktree, { "after-run-2.txt": "by hand\n" });
  return { task, first, second: codeNow(task) };
}

test("the worktree goes back to run 1, run 2 restarts on its own branch, and each state comes back whole", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { task, first, second } = await twoRuns(app, page);
    const { taskId, worktree, branch } = task;

    const dialog = await askWorkFrom(page, taskId, "Run 1");
    await expect(dialog).toContainText(
      `The worktree goes back to ${branch}, with the documents and the`,
    );
    await expect(dialog).toContainText(
      "Run 2 is kept as it is now, your own changes included.",
    );
    await expect(dialog.getByRole("status")).toHaveCount(0);
    await scanBothThemes(page);
    await shots(app, page, "work-from-run-1");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(codeNow(task)).toEqual(second);

    await workFrom(page, taskId, "Run 1");
    expect(codeNow(task)).toEqual(first);
    await expect(runItem(page, "Run 2")).not.toContainText("in the worktree");
    await shots(app, page, "in-run-1");

    await openStepOfRun2(page, "code");
    const restarting = await askRestart(page, { flow: "ship", step: "code" });
    await expect(restarting).toContainText(
      `The files go back to what they were after plan, on a new branch, ${branch}-run-2-restart-1.`,
    );
    await expect(restarting).toContainText(
      "Run 1 is kept as it is now, your own changes included.",
    );
    await scanBothThemes(page);
    await shots(app, page, "restart-run-2");
    await restart(restarting, "code");
    await expect
      .poll(() => branchOf(worktree))
      .toBe(`${branch}-run-2-restart-1`);
    await done(page);
    const restarted = codeNow(task);
    expect(restarted.files["after-run-2.txt"]).toBeUndefined();
    expect(restarted.files["hand.txt"]).toBeUndefined();
    expect(restarted.files["code.txt"]).toBe("coded by two\n");
    expect(git(worktree, "log", "-3", "--format=%s").split("\n")).toEqual([
      "code two",
      "plan",
      "add the flows",
    ]);

    await openTaskView(page, taskId);
    await expect(runItem(page, "Run 2, before restart 1")).toContainText(
      `${branch}-run-2`,
    );
    expect(await runNames(page)).toEqual([
      "Run 2",
      "Run 2, before restart 1",
      "Run 1",
    ]);
    await expect(runItem(page, "Run 2")).toContainText("in the worktree");
    await shots(app, page, "runs-after-restart");

    await workFrom(page, taskId, "Run 1");
    expect(codeNow(task)).toEqual(first);
    await workFrom(page, taskId, "Run 2, before restart 1");
    expect(codeNow(task)).toEqual(second);
    await workFrom(page, taskId, "Run 2");
    expect(codeNow(task)).toEqual(restarted);
  });
});

test("a run whose branch got other commits comes back on a branch of its own", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { task, first } = await twoRuns(app, page);
    const { root, taskId, branch } = task;
    const other = git(
      root,
      "commit-tree",
      `${branch}^{tree}`,
      "-p",
      branch,
      "-m",
      "made elsewhere",
    );
    git(root, "update-ref", `refs/heads/${branch}`, other);

    const dialog = await askWorkFrom(page, taskId, "Run 1");
    await expect(dialog).toContainText(
      `The code goes on a new branch, ${branch}-back-1.`,
    );
    await shots(app, page, "work-from-moved-branch");
    await dialog.getByRole("button", { name: "Work from Run 1" }).click();
    await expect(dialog).toBeHidden();

    await expect(runItem(page, "Run 1")).toContainText("in the worktree");
    expect(codeNow(task)).toEqual({ ...first, branch: `${branch}-back-1` });
    expect(git(root, "rev-parse", branch)).toBe(other);
  });
});

test("a restart stays on its branch while nothing was committed since the step, and leaves it once a commit was made", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await launched(app, page, {
      remote: repoWithFlows({ commits: false }),
      text: "/ship the login",
    });
    await done(page);
    const { worktree, taskId, branch } = task;
    put(worktree, { "hand.txt": "mine\n" });
    const played = codeNow(task);

    const same = await askRestart(page, { flow: "ship", step: "code" });
    await expect(same).toContainText(
      `The files go back to what they were after plan, still on ${branch}.`,
    );
    await expect(same).toContainText("What the run did so far is kept");
    await scanBothThemes(page);
    await shots(app, page, "restart-same-branch");
    await restart(same, "code");
    await expect.poll(() => filesIn(worktree)["hand.txt"]).toBeUndefined();
    await done(page);
    expect(branchOf(worktree)).toBe(branch);

    put(worktree, { "hand.txt": "committed\n" });
    commitAll(worktree, "by hand");
    const committed = codeNow(task);
    const moved = await askRestart(page, { flow: "ship", step: "code" });
    await expect(moved).toContainText(`on a new branch, ${branch}-restart-2.`);
    await restart(moved, "code");
    await expect.poll(() => branchOf(worktree)).toBe(`${branch}-restart-2`);
    await done(page);
    expect(git(worktree, "log", "-1", "--format=%s")).toBe("plan");

    await openTaskView(page, taskId);
    await expect(runItem(page, "Run 1, before restart 2")).toBeVisible();
    expect(await runNames(page)).toEqual([
      "Run 1",
      "Run 1, before restart 2",
      "Run 1, before restart 1",
    ]);
    await scanBothThemes(page);
    await workFrom(page, taskId, "Run 1, before restart 2");
    expect(codeNow(task)).toEqual(committed);
    await workFrom(page, taskId, "Run 1, before restart 1");
    expect(codeNow(task).files).toEqual(played.files);
  });
});

test("the variants of an A/B are tried again from the code before them, and the kept one comes back", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await launched(app, page, {
      remote: repoWithFlows({ commits: true }),
      text: "/compare",
    });
    const { worktree, taskId, branch } = task;
    const pick = async (label: string): Promise<void> => {
      await page
        .getByRole("radio", { name: new RegExp(`^${label}`, "u") })
        .first()
        .click();
      await page.getByRole("button", { name: `Keep ${label}` }).click();
      await done(page);
    };
    await pick("careful");
    const careful = codeNow(task);
    expect(careful.files["app.ts"]).toBe("careful\n");

    put(worktree, {
      ".verdikt/flows/compare.yaml": COMPARE.replace(
        "do you keep?",
        "do you keep now?",
      ),
    });
    const first = codeNow(task);
    await openAgain(page);
    await startedAgain(page, { number: 2, trusting: false });
    await pick("terse");
    const second = codeNow(task);
    expect(second.files["app.ts"]).toBe("terse\n");

    await workFrom(page, taskId, "Run 1");
    expect(codeNow(task)).toEqual(first);
    await openStepOfRun2(page, "after");
    await restart(
      await askRestart(page, { flow: "compare", step: "pick" }),
      "pick",
    );
    await expect.poll(() => branchOf(worktree)).toContain(`${branch}-run-2`);
    await pick("careful");
    const chosen = codeNow(task);
    expect(chosen.files["app.ts"]).toBe("careful\n");
    expect(chosen.files["terse.txt"]).toBeUndefined();
    expect(chosen.files["after.txt"]).toBe("after\n");

    await workFrom(page, taskId, "Run 1");
    expect(codeNow(task)).toEqual(first);
    await workFrom(page, taskId, "Run 2, before restart 1");
    expect(codeNow(task)).toEqual(second);
  });
});

test("parts built side by side, their merge and the step after them each restart from the files before", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { worktree } = await launched(app, page, {
      remote: repoWithFlows({ commits: true }),
      text: "/parts",
    });
    await done(page);
    const built = { "api.txt": "api\n", "ui.txt": "ui\n" };
    expect(filesIn(worktree)).toMatchObject({
      ...built,
      "after.txt": "after\n",
    });

    for (const step of ["after", "join", "parts"]) {
      put(worktree, { "hand.txt": `before ${step}\n` });
      await restart(await askRestart(page, { flow: "parts", step }), step);
      await expect.poll(() => filesIn(worktree)["hand.txt"]).toBeUndefined();
      await done(page);
      expect(filesIn(worktree)).toMatchObject({
        ...built,
        "after.txt": "after\n",
      });
    }
  });
});

test("a step of Claude restarts from the files before it, on the branch of its run", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await launched(app, page, {
      remote: repoWithFlows({ commits: true }),
      text: "/judged",
    });
    const { worktree, branch, taskId } = task;
    const judged = async (): Promise<void> => {
      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await typeHook(page, "Stop", { last_assistant_message: "Judged." });
      await done(page);
    };
    await expect
      .poll(() => filesIn(worktree)["plan.txt"], { timeout: 60_000 })
      .toBe("planned\n");
    await judged();
    put(worktree, { "verdict.txt": "good\n" });
    commitAll(worktree, "the verdict");

    const dialog = await askRestart(page, { flow: "judged", step: "judge" });
    await expect(dialog).toContainText(`on a new branch, ${branch}-restart-1.`);
    await restart(dialog, "judge");
    await expect.poll(() => branchOf(worktree)).toBe(`${branch}-restart-1`);
    expect(filesIn(worktree)["verdict.txt"]).toBeUndefined();
    expect(filesIn(worktree)["plan.txt"]).toBe("planned\n");
    await expect(flowStrip(page)).not.toContainText("Done");
    await shots(app, page, "restarted-claude-step");
    await judged();

    await openTaskView(page, taskId);
    await expect(runItem(page, "Run 1")).toContainText(`${branch}-restart-1`);
    await expect(runItem(page, "Run 1, before restart 1")).toBeVisible();
  });
});

test("a command that still runs in a terminal is named before the files change, and an idle shell is not", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { task } = await twoRuns(app, page);
    const { taskId, worktree } = task;
    const command = "tail -f /dev/null";
    const told = `${command} is still running in the terminal: its files change under it.`;
    await openTaskWork(page, taskId);
    await expect(taskShell(page)).toBeVisible();
    await expect(terminalScreen(page)).toContainText(/\S/u);

    const idle = await askWorkFrom(page, taskId, "Run 1");
    await expect(idle).toContainText("Run 2 is kept as it is now");
    await expect(idle.getByRole("status")).toHaveCount(0);
    await idle.getByRole("button", { name: "Cancel" }).click();

    await openTaskWork(page, taskId);
    await expect(terminalScreen(page)).toContainText(/\S/u);
    await page.keyboard.type(command);
    await page.keyboard.press("Enter");

    const working = await askWorkFrom(page, taskId, "Run 1");
    await expect(working.getByRole("status")).toHaveText(told);
    await scanBothThemes(page);
    await shots(app, page, "command-work-from");
    await working.getByRole("button", { name: "Cancel" }).click();

    await openStepOfRun2(page, "code");
    const restarting = await askRestart(page, { flow: "ship", step: "code" });
    await expect(restarting.getByRole("status")).toHaveText(told);
    await shots(app, page, "command-restart");
    await restarting.getByRole("button", { name: "Cancel" }).click();

    put(worktree, { "scripts/code.sh": codeScript("three", true) });
    const again = await openAgain(page);
    await expect(again.getByRole("status")).toHaveText(told);
    await shots(app, page, "command-run-again");
    await again.getByRole("button", { name: "Cancel" }).click();

    await workFrom(page, taskId, "Run 1");
    await openTaskWork(page, taskId);
    await expect(taskShell(page)).toBeVisible();
    await expect(taskShell(page).getByRole("status")).toHaveCount(0);
  });
});
