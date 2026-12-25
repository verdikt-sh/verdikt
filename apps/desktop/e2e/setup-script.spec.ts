import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  branchOption,
  fakeClaude,
  menuButton,
  openBranches,
  openNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
  writeLaunch,
} from "./script-tasks.js";

const PREPARED = "origin/prepared";
const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoPreparedOnOneBranch(): string {
  const made = repoWithoutLaunch();
  scratch.push(made);
  const { root } = made;
  const skill = join(root, ".claude", "skills", "tidy");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Tidy the code.\n");
  commitAll(root, "add a skill");
  git(join(root, ".."), "init", "--quiet", "--bare", "remote.git");
  git(root, "remote", "add", "origin", join(root, "..", "remote.git"));
  git(root, "push", "--quiet", "origin", "main");
  git(root, "checkout", "--quiet", "-b", "prepared");
  writeLaunch(root, "#!/bin/sh\necho ready\n");
  commitAll(root, "add launch.sh");
  git(root, "push", "--quiet", "origin", "prepared");
  git(root, "remote", "set-head", "origin", "main");
  return root;
}

async function openNoFlow(
  app: ElectronApplication,
  root: string,
): Promise<Page> {
  const page = await app.firstWindow();
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  return page;
}

async function startFrom(page: Page, branch: string): Promise<void> {
  await openBranches(page, "Repository");
  await branchOption(page, branch).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

function setupScript(page: Page): Locator {
  return menuButton(page, "Setup script");
}

function about(page: Page): Locator {
  return page.getByRole("dialog", { name: "Setup script" });
}

test("Setup script follows the branch the task starts from, whatever the checkout holds, and a script that lands on it", async () => {
  const root = repoPreparedOnOneBranch();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openNoFlow(app, root);
    await expect(page.getByText("Runs in its own worktree.")).toBeVisible();
    await expect(setupScript(page)).toHaveText("Add one");

    await startFrom(page, PREPARED);
    await expect(setupScript(page)).toHaveText("launch.sh");
    await setupScript(page).click();
    await expect(about(page)).toHaveText(
      ".verdikt/launch.shRuns once in each new worktree, before Claude starts.",
    );
    await scanBothThemes(page);
    await page.keyboard.press("Escape");
    await expect(about(page)).toHaveCount(0);
    await expect(prompt(page)).toBeVisible();

    await startFrom(page, "origin/main");
    await expect(setupScript(page)).toHaveText("Add one");
    git(root, "push", "--quiet", "origin", "prepared:main");
    await expect(setupScript(page)).toHaveText("launch.sh");
  });
});

test("Write it with Claude fills an empty prompt and launches nothing, and never touches a prompt already written", async () => {
  const root = repoPreparedOnOneBranch();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openNoFlow(app, root);
      const write = about(page).getByRole("button", {
        name: "Write it with Claude",
      });

      await setupScript(page).click();
      await expect(about(page)).toContainText("This repository has none.");
      await expect(about(page)).toContainText("once it is on origin/main.");
      await scanBothThemes(page);
      await write.click();

      await expect(about(page)).toHaveCount(0);
      await expect(prompt(page)).toBeFocused();
      await expect(prompt(page)).toHaveValue(
        /^Write \.verdikt\/launch\.sh for this repository\..*the first of 10 ports.*run it once to check it\.$/u,
      );
      await expect(page).toHaveURL(/\/new-task\?/u);
      await expect(
        page.getByRole("tree", { name: "Tasks" }).getByRole("treeitem"),
      ).toHaveCount(0);
      expect(git(root, "worktree", "list").split("\n")).toHaveLength(1);

      await prompt(page).fill("Fix the login");
      await setupScript(page).click();
      await expect(write).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(prompt(page)).toHaveValue("Fix the login");
    },
    { env: fakeClaude() },
  );
});

test("the pointer is a hand on the rows of the repositories, the branches, the suggestions and ⌘K", async () => {
  const root = repoPreparedOnOneBranch();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openNoFlow(app, root);

    await menuButton(page, "Repository").click();
    for (const row of [
      page.getByRole("menuitemradio", { name: "platform" }),
      page.getByRole("menuitem", { name: /^Start from/u }),
      page.getByRole("menuitem", { name: "Add a repository…" }),
    ]) {
      await expect(row).toHaveCSS("cursor", "pointer");
    }
    await page.keyboard.press("Escape");

    await openBranches(page, "Repository");
    await expect(branchOption(page, PREPARED)).toHaveCSS("cursor", "pointer");
    await branchOption(page, "origin/main").click();

    await prompt(page).fill("/ti");
    await expect(
      page.getByRole("listbox", { name: "Skills" }).getByRole("option"),
    ).toHaveCSS("cursor", "pointer");
    await prompt(page).fill("");

    await sendKeys(app, shortcut("command-menu"));
    await expect(
      page
        .getByRole("dialog", { name: "Command menu" })
        .getByRole("option")
        .first(),
    ).toHaveCSS("cursor", "pointer");
  });
});
