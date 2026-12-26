import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";

const ARGUMENT = "split the work";

const PARTS = `description: Build two parts side by side, then merge them all
version: 2
steps:
  - run: ./scripts/part.sh
    id: parts
    workspace: own
    foreach: |
      api
      ui
  - merge: all
  - run: ./scripts/check.sh
    id: check
`;

const PICKED = `description: Build two ways side by side, then keep one
version: 2
steps:
  - run: ./scripts/part.sh
    id: parts
    workspace: own
    foreach: |
      api
      ui
  - choose: \${{ steps.parts.outputs }}
    id: pick
    ask: Which part goes on?
    merge: winner
  - run: ./scripts/check.sh
    id: check
`;

function partScript(gate: string): string {
  return `#!/bin/sh
echo "$VERDIKT_VARIANT on $VERDIKT_PORT" > "$VERDIKT_VARIANT.txt"
while [ ! -f '${gate}' ]; do sleep 0.2; done
"$VERDIKT_COMMAND" output note=built
`;
}

function clashingPartScript(gate: string): string {
  return partScript(gate).replace(
    "while ",
    'echo "$VERDIKT_VARIANT" > prix.ts\nwhile ',
  );
}

const CHECK = `#!/bin/sh
for part in *.txt; do echo "$part: $(cat "$part")"; done
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writePersonalLanesFlow(
  home: string,
  {
    name,
    flow,
    part,
  }: {
    name: string;
    flow: string;
    part: string;
  },
): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  for (const [script, body] of [
    ["part.sh", part],
    ["check.sh", CHECK],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", script), body, { mode: 0o755 });
  }
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function laneRow(page: Page, lane: string): Locator {
  return tasksTree(page).getByRole("treeitem", {
    level: 4,
    name: new RegExp(`^${lane},`, "u"),
  });
}

function stepSessionRow(page: Page, title: RegExp): Locator {
  return tasksTree(page).getByRole("treeitem", { level: 3, name: title });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function lanesOf(repo: string): string[] {
  return git(repo, "worktree", "list")
    .split("\n")
    .filter((line) => line.includes(".lanes"));
}

function taskWorktreeOf(repo: string): string {
  const paths = git(repo, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree ") && !line.includes(".lanes"))
    .map((line) => line.slice("worktree ".length));
  return paths.at(1) ?? "";
}

function conflictLeft(page: Page): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: "prix.ts still has a conflict" });
}

async function startFlow(page: Page, name: string): Promise<void> {
  await prompt(page).fill(`/${name} ${ARGUMENT}`);
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function expectLaneEnd(page: Page, lane: string): Promise<void> {
  const row = laneRow(page, lane);
  await expect(row).toHaveAccessibleName(
    new RegExp(`^${lane}, parts-${lane} worktree, `, "u"),
  );
  await expect(row.locator("svg.lucide-git-branch")).toBeVisible();
  await expect(row).toContainText(new RegExp(`parts-${lane}$`, "u"));
}

test("two own lanes of a run: step play at once in worktrees of their own, each on its own port, and a merge: all step brings both parts into the task for the next step", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const gate = join(platform.root, "..", "parts-may-end");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalLanesFlow(await homeOf(app), {
      name: "parts",
      flow: PARTS,
      part: partScript(gate),
    });
    await startFlow(page, "parts");

    await expect(tasksTree(page)).toContainText("parts · 2 parts");
    for (const lane of ["api", "ui"]) await expectLaneEnd(page, lane);
    await expect.poll(() => lanesOf(platform.root)).toHaveLength(2);

    writeFileSync(gate, "");
    for (const lane of ["api", "ui"]) {
      await expect(laneRow(page, lane)).toHaveAccessibleName(`${lane}, merged`);
    }
    await stepSessionRow(page, /check/u).getByRole("link").click();
    await expect(stepArea(page)).toContainText(/api\.txt: api on \d+/u);
    await expect(stepArea(page)).toContainText(/ui\.txt: ui on \d+/u);
    const log = (await stepArea(page).textContent()) ?? "";
    const ports = ["api", "ui"].map(
      (lane) => new RegExp(`${lane} on (\\d+)`, "u").exec(log)?.[1],
    );
    expect(new Set(ports).size).toBe(2);
    await expect.poll(() => lanesOf(platform.root)).toEqual([]);

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
  });
});

test("two own lanes joined by a choose: step leave only the kept lane's part in the task, and no lane worktree once it is kept", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const gate = join(platform.root, "..", "parts-may-end");
  writeFileSync(gate, "");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    writePersonalLanesFlow(await homeOf(app), {
      name: "picked",
      flow: PICKED,
      part: partScript(gate),
    });
    await startFlow(page, "picked");

    await expect(choiceCard(page)).toContainText("Which part goes on?");
    await choiceCard(page).getByRole("radio", { name: "api" }).check();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAccessibilityViolations(page, { electron: true });
    }
    await choiceCard(page).getByRole("button", { name: "Keep api" }).click();

    await expect(choiceCard(page)).toBeHidden();
    await stepSessionRow(page, /check/u).getByRole("link").click();
    await expect(stepArea(page)).toContainText(/api\.txt: api on \d+/u);
    await expect(stepArea(page)).not.toContainText("ui.txt");
    await expect.poll(() => lanesOf(platform.root)).toEqual([]);
  });
});

test("a flow stopped on a conflict says which file still holds it, also after a relaunch, and puts the files back as they were before the merge", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeFileSync(join(platform.root, "prix.ts"), "start\n");
  git(platform.root, "add", "prix.ts");
  git(platform.root, "commit", "--quiet", "-m", "prices");
  const gate = join(platform.root, "..", "parts-may-end");
  writeFileSync(gate, "");
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  scratch.push({
    ...platform,
    remove: () => {
      rmSync(home.home, { recursive: true, force: true });
    },
  });
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      writePersonalLanesFlow(await homeOf(app), {
        name: "parts",
        flow: PARTS,
        part: clashingPartScript(gate),
      });
      await startFlow(page, "parts");

      const prices = (): string =>
        readFileSync(join(taskWorktreeOf(platform.root), "prix.ts"), "utf8");
      await expect(laneRow(page, "ui")).toBeVisible();
      await expect.poll(prices).toContain("<<<<<<<");
      await expect(conflictLeft(page)).toBeHidden();
      await page.getByRole("button", { name: "Flow actions" }).click();
      await page.getByRole("menuitem", { name: "Stop flow…" }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Stop flow" })
        .click();

      await expect(conflictLeft(page)).toBeVisible();
      expect(prices()).toContain("<<<<<<<");
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }
    },
    { home },
  );
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expect(conflictLeft(page)).toBeVisible();
      const worktree = taskWorktreeOf(platform.root);

      await conflictLeft(page)
        .getByRole("button", { name: "Put the files back" })
        .click();

      await expect(
        page.getByText("The files are back as before the merge"),
      ).toBeVisible();
      await expect(conflictLeft(page)).toBeHidden();
      expect(readFileSync(join(worktree, "prix.ts"), "utf8")).toBe("start\n");
      expect(existsSync(join(worktree, "api.txt"))).toBe(false);
      expect(
        git(platform.root, "for-each-ref", "refs/verdikt/replaced"),
      ).not.toBe("");
    },
    { home },
  );
});
