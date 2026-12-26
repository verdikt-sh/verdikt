import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import { openTaskView, scanBothThemes } from "./new-task-screen.js";
import {
  archiveTask,
  flowStrip,
  type Launched,
  launched,
  openAgain,
  openAgainFromTheRow,
  put,
  type Remote,
  restoreTask,
  shots,
  startedAgain,
  stateOf,
} from "./run-again-task.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const SHIP = `description: Plan, then build
steps:
  - run: ./scripts/plan.sh
    id: plan
  - run: ./scripts/build.sh
    id: build
`;

const PLAN = `#!/bin/sh
set -e
folder=$(ls -d .verdikt/tasks/*/ | head -1)
mkdir -p src
echo planned > src/plan.txt
git add src/plan.txt
git -c user.name=Test -c user.email=test@verdikt.invalid -c commit.gpgsign=false commit --quiet -m plan
echo "the plan" > "$folder/plan.md"
`;

function buildScript(version: string): string {
  return `#!/bin/sh
set -e
folder=$(ls -d .verdikt/tasks/*/ | head -1)
echo "built by ${version}" > src/build.txt
git add src/build.txt
git -c user.name=Test -c user.email=test@verdikt.invalid -c commit.gpgsign=false commit --quiet -m "build ${version}"
echo "report of ${version}" > "$folder/report.md"
`;
}

const LEFT_BY_HAND = {
  "src/hand.txt": "mine\n",
  "src/été à la mer/notes finales.txt": "du soleil\n",
  "README.md": "read me\nchanged by hand\n",
};

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.setTimeout(300_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function repoWithShip(): Remote {
  const made = repoWithoutLaunch();
  scratch.push(made);
  const origin = join(dirname(made.root), "origin.git");
  git(dirname(made.root), "init", "--bare", "--quiet", origin);
  put(made.root, {
    "README.md": "read me\n",
    "old.txt": "to be deleted\n",
    ".verdikt/flows/ship.yaml": SHIP,
    "scripts/plan.sh": PLAN,
    "scripts/build.sh": buildScript("one"),
  });
  commitAll(made.root, "add the flow");
  git(made.root, "remote", "add", "origin", origin);
  git(made.root, "push", "--quiet", "-u", "origin", "main");
  return { root: made.root, origin };
}

function refsOf({ root }: Launched): string {
  return git(root, "for-each-ref");
}

function runList(page: Page): Locator {
  return page.getByRole("main").getByRole("region", { name: "Runs" });
}

function runItem(page: Page, name: string): Locator {
  return runList(page).getByRole("listitem", { name, exact: true });
}

function codeOf(page: Page, name: string): Locator {
  return page.getByRole("dialog", { name: `Code of ${name}`, exact: true });
}

function fileIn(dialog: Locator, name: RegExp): Locator {
  return dialog
    .getByRole("region", { name: "Changed files" })
    .getByRole("button", { name });
}

async function close(dialog: Locator): Promise<void> {
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
}

async function ranAgain(
  page: Page,
  { worktree }: Launched,
  number: number,
): Promise<void> {
  put(worktree, { "scripts/build.sh": buildScript(`run ${String(number)}`) });
  await openAgain(page);
  await startedAgain(page, { number, trusting: true });
  await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
}

async function expectTwoRuns(page: Page, { branch }: Launched): Promise<void> {
  const first = runItem(page, "Run 1");
  const second = runItem(page, "Run 2");
  await expect(second).toContainText("in the worktree");
  await expect(second).toContainText(`${branch}-run-2`);
  await expect(second).toContainText("3 files");
  await expect(second).toContainText("1 file not committed");
  await expect(first).not.toContainText("in the worktree");
  await expect(first).toContainText(branch);
  await expect(first).toContainText("7 files");
  await expect(first).toContainText("5 files not committed");
  await expect(first).toContainText("3 documents");
}

test("the runs of a task are listed, the code of each is read, and two are compared, with nothing written", async () => {
  const home = prepareTestHome();
  homes.push(home.home);
  const userData = test.info().outputPath("user-data");
  let task: Launched | null = null;
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      const made = await launched(app, page, {
        remote: repoWithShip(),
        text: "/ship the login",
      });
      task = made;
      const { worktree, branch, taskId } = made;
      await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
      await openTaskView(page, taskId);
      await expect(page.getByRole("main")).toContainText("report.md");
      await expect(runList(page)).toBeHidden();
      await shots(app, page, "one-run");

      put(worktree, LEFT_BY_HAND);
      rmSync(join(worktree, "old.txt"));
      put(worktree, { "scripts/build.sh": buildScript("two") });
      await openAgainFromTheRow(page);
      await startedAgain(page, { number: 2, trusting: true });
      await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
      await expect(page.getByRole("banner")).toContainText("build · run 2");
      await shots(app, page, "header-run-2");

      await openTaskView(page, taskId);
      await expect(
        runList(page).getByRole("listitem").first(),
      ).toHaveAccessibleName("Run 2");
      await expectTwoRuns(page, made);
      await scanBothThemes(page);
      await shots(app, page, "two-runs");
      const left = { ...stateOf(made), refs: refsOf(made) };

      await runItem(page, "Run 1")
        .getByRole("button", { name: "See code" })
        .click();
      const first = codeOf(page, "Run 1");
      await expect(first).toContainText(`Read only, on ${branch}`);
      await expect(fileIn(first, /./u)).toHaveCount(7);
      await expect(fileIn(first, /^D\s*old\.txt/u)).toContainText(
        "not committed",
      );
      await expect(fileIn(first, /src\/plan\.txt/u)).not.toContainText(
        "not committed",
      );
      await fileIn(first, /old\.txt/u).click();
      await expect(
        first.getByRole("region", { name: "Changes to old.txt" }),
      ).toContainText("to be deleted");
      await fileIn(first, /notes finales/u).click();
      await expect(
        first.getByRole("region", {
          name: "Changes to src/été à la mer/notes finales.txt",
        }),
      ).toContainText("du soleil");
      await fileIn(first, /src\/hand\.txt/u).click();
      await expect(
        first.getByRole("region", { name: "Changes to src/hand.txt" }),
      ).toContainText("mine");
      await scanBothThemes(page);
      await shots(app, page, "code-of-run-1");
      await close(first);
      await expect(
        runItem(page, "Run 1").getByRole("button", { name: "See code" }),
      ).toBeFocused();

      await runItem(page, "Run 1")
        .getByRole("button", { name: "Actions of Run 1" })
        .click();
      await shots(app, page, "menu-of-run-1");
      await page.getByRole("menuitem", { name: "Compare with Run 2" }).click();
      const second = codeOf(page, "Run 2");
      await expect(
        second.getByRole("combobox", { name: "Compared with" }),
      ).toContainText("Compared with Run 1");
      await expect(fileIn(second, /^A\s*old\.txt/u)).toBeVisible();
      await expect(fileIn(second, /src\/plan\.txt/u)).toHaveCount(0);
      await fileIn(second, /src\/build\.txt/u).click();
      const built = second.getByRole("region", {
        name: "Changes to src/build.txt",
      });
      await expect(built).toContainText("built by one");
      await expect(built).toContainText("built by two");
      await scanBothThemes(page);
      await shots(app, page, "run-2-compared-with-run-1");
      await second.getByRole("combobox", { name: "Compared with" }).click();
      await page
        .getByRole("option", { name: "Since the start of the task" })
        .click();
      await expect(fileIn(second, /src\/plan\.txt/u)).toBeVisible();
      await expect(fileIn(second, /./u)).toHaveCount(3);
      await close(second);

      expect({ ...stateOf(made), refs: refsOf(made) }).toEqual(left);

      await runItem(page, "Run 1")
        .getByRole("button", { name: "See code" })
        .click();
      await codeOf(page, "Run 1")
        .getByRole("button", { name: "report.md" })
        .click();
      await expect(codeOf(page, "Run 1")).toBeHidden();
      await expect(page.getByText("report of one").first()).toBeVisible();
    },
    { home },
  );
  const reopened = task as Launched | null;
  if (reopened === null) throw new Error("the task was not launched");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await expect(
        page
          .getByRole("tree", { name: "Tasks" })
          .getByRole("treeitem", { level: 1 }),
      ).toHaveCount(1);
      await openTaskView(page, reopened.taskId);
      await expectTwoRuns(page, reopened);

      await archiveTask(page);
      await expect.poll(() => existsSync(reopened.worktree)).toBe(false);
      await restoreTask(page, "the login");
      await openTaskView(page, reopened.taskId);
      await expectTwoRuns(page, reopened);
      await runItem(page, "Run 1")
        .getByRole("button", { name: "See code" })
        .click();
      const restored = codeOf(page, "Run 1");
      await expect(fileIn(restored, /./u)).toHaveCount(7);
      await fileIn(restored, /src\/hand\.txt/u).click();
      await expect(
        restored.getByRole("region", { name: "Changes to src/hand.txt" }),
      ).toContainText("mine");
      await shots(app, page, "restored");
    },
    { home },
  );
});

test("nine runs stay readable, and the oldest compares with the current state of the worktree", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const task = await launched(app, page, {
      remote: repoWithShip(),
      text: "/ship the login",
    });
    await expect(flowStrip(page)).toContainText("Done", { timeout: 60_000 });
    for (let number = 2; number <= 9; number += 1) {
      await ranAgain(page, task, number);
    }
    await openTaskView(page, task.taskId);

    await expect(runList(page).getByRole("listitem")).toHaveCount(9);
    await expect(runItem(page, "Run 9")).toContainText("in the worktree");
    for (let number = 1; number <= 9; number += 1) {
      await expect(runItem(page, `Run ${String(number)}`)).toContainText(
        "3 documents",
      );
    }
    await shots(app, page, "nine-runs");

    put(task.worktree, { "now.txt": "just written\n" });
    await runItem(page, "Run 1")
      .getByRole("button", { name: "Actions of Run 1" })
      .click();
    await page.getByRole("menuitem", { name: "Compare with Run 9" }).click();
    const current = codeOf(page, "Run 9");
    await fileIn(current, /now\.txt/u).click();
    await expect(
      current.getByRole("region", { name: "Changes to now.txt" }),
    ).toContainText("just written");
    await expect(fileIn(current, /src\/build\.txt/u)).toBeVisible();
  });
});
