import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addRepository,
  openNewTask,
  outsideAnyRepo,
  removeScratch,
} from "./new-task-screen.js";
import { homeOf, type ScriptRepo } from "./script-tasks.js";
import { startHookedSession, typeHook } from "./session-status-screen.js";

const PROMPT = "Zanzibar lighthouse keeps blinking";

const ENV_NAME = "CLAUDE_E2E_MARKER";

const ENV_VALUE = "marmalade-on-toast";

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  removeScratch();
});

function clipboardText(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

function chooseInHelpMenu(app: ElectronApplication): Promise<void> {
  return app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.find((menu) => menu.role === "help")
      ?.submenu?.items.find((entry) => entry.label === "Copy diagnostics")
      ?.click();
  });
}

async function copied(app: ElectronApplication, page: Page): Promise<string> {
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Diagnostics copied" }),
  ).toBeVisible();
  return clipboardText(app);
}

function branchesOf(repo: string): string[] {
  return git(repo, "branch", "--format=%(refname:short)")
    .split("\n")
    .filter((branch) => branch !== "" && branch !== "main");
}

test("Help → Copy diagnostics copies what happened, and nothing private", async () => {
  const notes = outsideAnyRepo("notes");
  mkdirSync(notes, { recursive: true });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addRepository(app, page, notes);
      await expect(
        page.getByText("That folder is not in a git repository."),
      ).toBeVisible();
      const repo = await startHookedSession(app, page, PROMPT);
      scratch.push(repo);
      await typeHook(page, "UserPromptSubmit", { prompt: PROMPT });
      let branches: string[] = [];
      await expect
        .poll(() => {
          branches = branchesOf(repo.root);
          return branches.length;
        })
        .toBeGreaterThan(0);

      await chooseInHelpMenu(app);
      const text = await copied(app, page);

      expect(text).toContain("Screen:\n  /tasks/$taskId/sessions/$sessionId\n");
      expect(text).toMatch(/UserPromptSubmit \w/u);
      expect(text).toContain(ENV_NAME);
      expect(text).toMatch(/ action repo\.add\n/u);
      expect(text).toMatch(/ shortcut new-task\n/u);
      expect(text).toMatch(/ screen \/tasks\/\$taskId/u);
      expect(text).toMatch(/rpc call failed procedure=\S*repo\.add request=/u);
      expect(text).toContain("REPO.NOT_A_REPOSITORY");

      const home = await homeOf(app);
      for (const kept of [
        PROMPT,
        ENV_VALUE,
        repo.root,
        "platform",
        notes,
        home,
        ...branches,
      ]) {
        expect(text).not.toContain(kept);
      }
    },
    { env: { [ENV_NAME]: ENV_VALUE } },
  );
});
