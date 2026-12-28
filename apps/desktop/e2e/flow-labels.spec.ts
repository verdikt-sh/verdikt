import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskView,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";

const STEP_IN_URL = /\/tasks\/([\w-]+)\/runs\/[\w-]+\/steps\/0$/u;

const FLOWS = {
  triage: `description: Find the client of a ticket
labels:
  client: \${{ steps.identify.outputs.client }}
steps:
  - run: ./scripts/identify.sh
    id: identify
    outputs:
      client: { type: text }
`,
  report: `description: Report to a client
inputs:
  client: { type: text, required: true }
labels:
  client: \${{ inputs.client }}
steps:
  - run: ./scripts/report.sh
    id: report
`,
} as const;

const SCRIPTS = {
  "identify.sh": `#!/bin/sh\n"$VERDIKT_COMMAND" output client=acme\n`,
  "report.sh": `#!/bin/sh\necho "reported"\n`,
} as const;

let repo: ScriptRepo;
let home: ReturnType<typeof prepareTestHome>;

test.beforeEach(() => {
  repo = repoWithoutLaunch();
  home = prepareTestHome();
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  for (const [name, script] of Object.entries(SCRIPTS)) {
    writeFileSync(join(verdikt, "scripts", name), script, { mode: 0o755 });
  }
});

test.afterEach(() => {
  repo.remove();
  rmSync(home.home, { recursive: true, force: true });
});

function labels(page: Page): Locator {
  return page.getByRole("group", { name: "Labels" });
}

function question(page: Page): Locator {
  return page.getByRole("dialog", { name: "This flow sets another label" });
}

async function submit(page: Page, text: string): Promise<void> {
  await prompt(page).fill(text);
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function triagedTask(
  app: ElectronApplication,
  page: Page,
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, repo.root);
  await submit(page, "/triage");
  await expect(page).toHaveURL(STEP_IN_URL);
  const taskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
  await openTaskView(page, taskId);
  return taskId;
}

test("a step finds the client of the task, and a second flow for another client asks before it starts", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await triagedTask(app, page);
      await expect(
        labels(page).getByTitle("client=acme, set by identify", {
          exact: true,
        }),
      ).toBeVisible({ timeout: 30_000 });

      const openNewSession = async (): Promise<void> => {
        await page
          .getByRole("link", { name: /^New (standalone )?session/u })
          .first()
          .click();
        await expect(prompt(page)).toBeFocused();
      };
      await openNewSession();
      await submit(page, "/report nova");
      await expect(question(page)).toContainText("acme");
      await expect(
        question(page).getByRole("button", { name: "Start a new task" }),
      ).toBeFocused();
      await scanBothThemes(page);
      await question(page).getByRole("button", { name: "Cancel" }).click();
      await expect(prompt(page)).toHaveValue("/report nova");

      await page.keyboard.press("ControlOrMeta+Enter");
      await question(page)
        .getByRole("button", { name: "Change this task" })
        .click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}/runs/`, "u"));
      await openTaskView(page, taskId);
      await expect(
        labels(page).getByTitle("client=nova, set by /report", { exact: true }),
      ).toBeVisible();
    },
    { home },
  );
});
