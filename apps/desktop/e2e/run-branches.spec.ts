import { existsSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeClaude } from "./fake-claude.js";
import { git, installSlowGit } from "./git-repo.js";
import { type LaunchOptions, withApp } from "./launch-app.js";
import { prompt, scanBothThemes } from "./new-task-screen.js";
import {
  archiveTask,
  filesIn,
  flowStrip,
  type Launched,
  launched,
  openAgain,
  openAgainFromTheRow,
  openTaskPage,
  put,
  type Remote,
  restoreTask,
  runRow,
  startButton,
  startedAgain,
  stateOf,
} from "./run-again-task.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { sessionTerminal } from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { shots } from "./shots.js";
import { expectTerminalText } from "./terminal-screen.js";

const SHIP = `description: Plan, code, then push
steps:
  - run: ./scripts/plan.sh
    id: plan
  - run: ./scripts/code.sh
    id: code
  - run: ./scripts/push.sh
    id: push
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

const COMMIT =
  'git -c user.name=Test -c user.email=test@verdikt.invalid -c commit.gpgsign=false commit --quiet -m "$1"';

const HEADER = `#!/bin/sh
set -e
folder=$(ls -d .verdikt/tasks/*/ | head -1)
save() { ${COMMIT}; }
`;

const PLAN_SCRIPT = `${HEADER}
echo planned > plan.ts
git add plan.ts
save plan
echo draft > draft.ts
echo "the plan" > "$folder/plan.md"
`;

const CODE_SCRIPT = `${HEADER}
echo coded > code.ts
git add code.ts
save code
echo "changed by run 1" > app.ts
echo new > new.ts
rm draft.ts
echo "the plan, followed" > "$folder/plan.md"
echo "the report" > "$folder/report.md"
`;

const CODE_TWICE = `${HEADER}
echo "coded twice" > code.ts
git add code.ts
save "code again"
`;

const PUSH_SCRIPT = `#!/bin/sh
git push --quiet -u origin HEAD
echo "pushed $(git branch --show-current)"
`;

const TRY_SCRIPT = `#!/bin/sh
echo "$VERDIKT_VARIANT" > app.ts
echo "$VERDIKT_VARIANT" > "$VERDIKT_VARIANT.ts"
`;

const MODIFIED = {
  ship: { "scripts/code.sh": CODE_TWICE },
  added: {
    ".verdikt/flows/ship.yaml": `${SHIP}  - run: ./scripts/plan-again.sh
    id: again
`,
    "scripts/plan-again.sh": "#!/bin/sh\necho again\n",
  },
};

const PUT_BACK =
  "Verdikt closed while it was changing the files of this worktree. It put them all back: nothing started, and nothing was lost.";

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.setTimeout(240_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function launchesOf({ root }: Remote): string[] {
  const file = join(dirname(root), "launches");
  return existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean)
    : [];
}

function repoWithRemote(): Remote {
  const made = repoWithoutLaunch();
  scratch.push(made);
  const origin = join(dirname(made.root), "origin.git");
  git(dirname(made.root), "init", "--bare", "--quiet", origin);
  put(made.root, {
    "app.ts": "start\n",
    ".verdikt/launch.sh": `#!/bin/sh\necho launched >> '${join(dirname(made.root), "launches")}'\n`,
    ".gitignore": ".env\n",
    ".verdikt/flows/ship.yaml": SHIP,
    ".verdikt/flows/compare.yaml": COMPARE,
    "scripts/plan.sh": PLAN_SCRIPT,
    "scripts/code.sh": CODE_SCRIPT,
    "scripts/push.sh": PUSH_SCRIPT,
    "scripts/try.sh": TRY_SCRIPT,
    "scripts/after.sh": "#!/bin/sh\necho after > after.ts\n",
  });
  commitAll(made.root, "add the flows");
  git(made.root, "remote", "add", "origin", origin);
  git(made.root, "push", "--quiet", "-u", "origin", "main");
  return { root: made.root, origin };
}

async function shipped(
  app: ElectronApplication,
  page: Page,
): Promise<Launched> {
  const task = await launched(app, page, {
    remote: repoWithRemote(),
    text: "/ship the login",
  });
  await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
  return task;
}

test("a run from the middle works on its own branch, from the code before the step, and loses nothing of run 1", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await shipped(app, page);
    const { worktree, branch, origin, root, taskId } = task;
    const folder = `.verdikt/tasks/${basename(worktree)}`;
    put(worktree, {
      ...MODIFIED.ship,
      "hand.ts": "by hand\n",
      ".env": "SECRET=1\n",
    });
    git(worktree, "add", "hand.ts");
    const left = stateOf(task);
    const commit = git(root, "rev-parse", branch);
    await expect.poll(() => launchesOf(task)).toEqual(["launched"]);
    const pushed = git(origin, "rev-parse", branch);
    expect(pushed).toBe(commit);

    const dialog = await openAgain(page);
    await expect(dialog).toContainText(
      `Starts on a new branch, ${branch}-run-2, from the files as they were after plan. The commits stay on ${branch}. Verdikt itself keeps the files not committed, your own changes included. The modified flow comes along, not committed.`,
    );
    await scanBothThemes(page);
    await shots(app, page, "52-dialog");
    await startedAgain(page, { number: 2, trusting: true });
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });

    expect(launchesOf(task)).toEqual(["launched"]);
    expect(git(worktree, "branch", "--show-current")).toBe(`${branch}-run-2`);
    const now = filesIn(worktree);
    expect(now).toEqual({
      ...left.files,
      "app.ts": "start\n",
      "code.ts": "coded twice\n",
      "draft.ts": "draft\n",
      [`${folder}/plan.md`]: "the plan\n",
      [`${folder}/variants/_run@r1/plan.md`]: "the plan, followed\n",
      [`${folder}/variants/_run@r1/report.md`]: "the report\n",
      "hand.ts": undefined,
      "new.ts": undefined,
      [`${folder}/report.md`]: undefined,
    });
    expect(git(worktree, "log", "--format=%s", "-3").split("\n")).toEqual([
      "code again",
      "plan",
      "add the flows",
    ]);
    expect(git(worktree, "status", "--porcelain", "scripts")).toContain(
      "scripts/code.sh",
    );

    expect(git(root, "rev-parse", branch)).toBe(commit);
    expect(git(origin, "rev-parse", branch)).toBe(pushed);
    expect(git(origin, "rev-parse", `${branch}-run-2`)).toBe(
      git(worktree, "rev-parse", "HEAD"),
    );
    const last = `refs/verdikt/checkpoints/${taskId}/r1/last`;
    for (const path of ["hand.ts", "new.ts", "app.ts", "code.ts"]) {
      expect(`${git(root, "show", `${last}:${path}`)}\n`).toBe(
        left.files[path],
      );
    }
    expect(git(root, "ls-tree", "-r", "--name-only", last)).not.toContain(
      ".env",
    );

    await shots(app, page, "54-push-run-2");
    await openTaskPage(page, taskId);
    await expect(page.getByRole("main")).toContainText(`${branch}-run-2`);
    await expect(page.getByRole("main")).toContainText("report.md");
    await expect(page.getByRole("main")).toContainText("Run 1");
    await expect(page.getByRole("main")).not.toContainText("_run");
    await scanBothThemes(page);
    await shots(app, page, "53-task-page-run-2");
  });
});

test("steps added at the end go on in the same branch with the current files", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await shipped(app, page);
    put(task.worktree, { ...MODIFIED.added, "hand.ts": "by hand\n" });
    const left = stateOf(task);

    const dialog = await openAgain(page);
    await expect(dialog).toContainText(
      `Goes on in the same worktree, on ${task.branch}, with the files as they are now.`,
    );
    await shots(app, page, "added-at-the-end");
    await startedAgain(page, { number: 2, trusting: true });
    await expect(flowStrip(page)).toContainText("Done");

    expect(stateOf(task)).toEqual(left);
  });
});

test("another variant chosen in run 2 has its code in the worktree", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { worktree, branch } = await launched(app, page, {
      remote: repoWithRemote(),
      text: "/compare",
    });
    const keep = (label: string): Locator =>
      page.getByRole("button", { name: `Keep ${label}` });
    const pick = async (label: string): Promise<void> => {
      await page
        .getByRole("radio", { name: new RegExp(`^${label}`, "u") })
        .first()
        .click();
      await keep(label).click();
    };
    await pick("careful");
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
    expect(filesIn(worktree)["app.ts"]).toBe("careful\n");

    put(worktree, {
      ".verdikt/flows/compare.yaml": COMPARE.replace(
        "do you keep?",
        "do you keep now?",
      ),
    });
    const dialog = await openAgain(page);
    await expect(dialog).toContainText(`${branch}-run-2`);
    await startedAgain(page, { number: 2, trusting: false });
    await pick("terse");
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });

    const files = filesIn(worktree);
    expect(files["app.ts"]).toBe("terse\n");
    expect(files["terse.ts"]).toBe("terse\n");
    expect(files["careful.ts"]).toBeUndefined();
    expect(git(worktree, "branch", "--show-current")).toBe(`${branch}-run-2`);
    await shots(app, page, "55-other-variant");
  });
});

const CLOSINGS = [
  {
    moment: "making the branch",
    argument: "verdikt: the worktree goes to another run",
  },
  { moment: "writing the files", argument: "restore" },
  { moment: "writing the index", argument: "--refresh" },
];

for (const [index, { moment, argument }] of CLOSINGS.entries()) {
  test(`Verdikt closed while ${moment} puts every file back at the next launch, and says so`, async () => {
    const home = prepareTestHome();
    homes.push(home.home);
    const slow = installSlowGit(test.info().outputPath(), 30, argument, {
      armed: false,
    });
    const userData = test.info().outputPath("user-data");
    const claude = fakeClaude();
    const options: LaunchOptions = {
      home,
      env: { ...claude, PATH: `${slow.bin}:${claude.PATH ?? ""}` },
    };
    const { task, left } = await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        const made = await shipped(app, page);
        put(made.worktree, { ...MODIFIED.ship, "hand.ts": "by hand\n" });
        const before = stateOf(made);
        await openAgain(page);
        slow.arm();
        await startButton(page, 2).click();
        await page.getByRole("button", { name: "Trust and start" }).click();
        await expect.poll(slow.started, { timeout: 60_000 }).toBe(true);
        app.process().kill("SIGKILL");
        return { task: made, left: before };
      },
      options,
    );

    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await openTaskPage(page, task.taskId);
        const notice = page.getByRole("status").filter({ hasText: PUT_BACK });
        await expect(notice).toBeVisible({ timeout: 60_000 });
        expect(stateOf(task)).toEqual(left);
        await expect(runRow(page, /run 2/u)).toHaveCount(0);
        await scanBothThemes(page);
        await shots(app, page, `runs-11-put-back-${String(index + 1)}`);

        await notice.getByRole("button", { name: "Dismiss" }).click();
        await expect(notice).toHaveCount(0);
        await page.reload();
        await expect(page.getByRole("main")).toContainText(task.branch);
        await expect(notice).toHaveCount(0);
      },
      { home },
    );
  });
}

test("a run starts from the middle after the task was archived and restored", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await shipped(app, page);
    const { worktree, branch, root, taskId } = task;
    const checkpoints = (): string =>
      git(root, "for-each-ref", `refs/verdikt/checkpoints/${taskId}`);
    const taken = checkpoints();
    expect(taken.split("\n")).toHaveLength(3);
    put(worktree, MODIFIED.ship);

    await archiveTask(page);
    await expect.poll(() => existsSync(worktree)).toBe(false);
    expect(checkpoints()).toBe(taken);
    await restoreTask(page, "the login");
    await expect
      .poll(() => filesIn(worktree)["scripts/code.sh"])
      .toBe(CODE_TWICE);
    await openAgainFromTheRow(page);
    await startedAgain(page, { number: 2, trusting: true });
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });

    expect(git(worktree, "branch", "--show-current")).toBe(`${branch}-run-2`);
    expect(filesIn(worktree)["app.ts"]).toBe("start\n");
    expect(filesIn(worktree)["draft.ts"]).toBe("draft\n");
    await shots(app, page, "restored-then-run-2");
  });
});

for (const operation of ["merge", "rebase"] as const) {
  test(`a ${operation} under way is told in the dialog, and nothing starts`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      const task = await shipped(app, page);
      const { worktree } = task;
      put(worktree, { "app.ts": "ours\n" });
      commitAll(worktree, "ours");
      git(worktree, "switch", "--quiet", "-c", "theirs", "HEAD~1");
      put(worktree, { "app.ts": "theirs\n" });
      commitAll(worktree, "theirs");
      git(worktree, "switch", "--quiet", task.branch);
      expect(() => git(worktree, operation, "theirs")).toThrow();
      put(worktree, MODIFIED.ship);
      const left = stateOf(task);

      const dialog = await openAgain(page);

      await expect(dialog).toContainText(
        `A ${operation} is under way in this worktree. Finish it or abort it, then start.`,
      );
      await expect(dialog).not.toContainText("-run-2");
      await expect(startButton(page, 2)).toBeDisabled();
      expect(stateOf(task)).toEqual(left);
      await scanBothThemes(page);
      await shots(app, page, `runs-10-${operation}`);
    });
  });
}

test("a session at work refuses the run, names itself, and nothing changes", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await shipped(app, page);
    put(task.worktree, MODIFIED.ship);
    await openTaskPage(page, task.taskId);
    await page
      .getByRole("main")
      .getByRole("link", { name: "New standalone session" })
      .click();
    await prompt(page).fill("Tidy up");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expectTerminalText(page, "fake claude");
    await comeBackToTheApp(page);
    await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
    await typeHook(page, "UserPromptSubmit");
    const left = stateOf(task);
    await openAgainFromTheRow(page);
    await startButton(page, 2).click();
    await page.getByRole("button", { name: "Trust and start" }).click();

    const toast = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "The files of this task cannot change now" });
    await expect(toast).toContainText(
      /The session “.+” is at work in this task: wait for its end or stop it first\./u,
    );
    expect(stateOf(task)).toEqual(left);
    await shots(app, page, "runs-08-session-at-work");
  });
});

test("a branch changed by hand is the one run 2 starts beside, and neither loses a commit", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await shipped(app, page);
    const { worktree, root, branch } = task;
    git(worktree, "switch", "--quiet", "-c", "mine");
    put(worktree, { "mine.ts": "mine\n" });
    commitAll(worktree, "mine");
    put(worktree, MODIFIED.ship);
    const mine = git(root, "rev-parse", "mine");
    const first = git(root, "rev-parse", branch);

    const dialog = await openAgain(page);
    await expect(dialog).toContainText("mine-run-2");
    await startedAgain(page, { number: 2, trusting: true });
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });

    expect(git(worktree, "branch", "--show-current")).toBe("mine-run-2");
    expect(git(root, "rev-parse", "mine")).toBe(mine);
    expect(git(root, "rev-parse", branch)).toBe(first);
    expect(filesIn(worktree)["mine.ts"]).toBeUndefined();
  });
});
