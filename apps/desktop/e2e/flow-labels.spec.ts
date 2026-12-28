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
  audit: `description: Audit the work of the house
labels:
  client: house
steps:
  - run: ./scripts/report.sh
    id: audit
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
  return page.getByRole("dialog", { name: "Change client on this task?" });
}

function client(page: Page): Locator {
  return page.getByRole("combobox", { name: /^client/u });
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

test("a second flow keeps the client a step found, and changes it only once confirmed", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await triagedTask(app, page);
      const acme = labels(page).getByTitle("client=acme, set by identify", {
        exact: true,
      });
      await expect(acme).toBeVisible({ timeout: 30_000 });

      const openNewSession = async (): Promise<void> => {
        await openTaskView(page, taskId);
        await page
          .getByRole("link", { name: /^New (standalone )?session/u })
          .first()
          .click();
        await expect(prompt(page)).toBeFocused();
      };
      const runs = new RegExp(`/tasks/${taskId}/runs/`, "u");
      await openNewSession();
      await submit(page, "/report");
      await expect(page).toHaveURL(runs);
      await openTaskView(page, taskId);
      await expect(acme).toBeVisible();

      await openNewSession();
      await prompt(page).fill("/report");
      await expect(client(page)).toHaveValue("acme");
      await scanBothThemes(page);
      await client(page).fill("nova");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(question(page)).toContainText("acme");
      await expect(question(page)).toContainText("nova");
      await scanBothThemes(page);
      await question(page).getByRole("button", { name: "Cancel" }).click();
      await expect(prompt(page)).toHaveValue("/report");
      await expect(client(page)).toHaveValue("nova");

      await page.keyboard.press("ControlOrMeta+Enter");
      await question(page)
        .getByRole("button", { name: /^Change and launch/u })
        .click();
      await expect(page).toHaveURL(runs);
      await openTaskView(page, taskId);
      await expect(
        labels(page).getByTitle("client=nova, set by /report", { exact: true }),
      ).toBeVisible();
    },
    { home },
  );
});

test("a flow that always sets another client starts in a new task", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await triagedTask(app, page);
      const acme = labels(page).getByTitle("client=acme, set by identify", {
        exact: true,
      });
      await expect(acme).toBeVisible({ timeout: 30_000 });
      await page
        .getByRole("link", { name: /^New (standalone )?session/u })
        .first()
        .click();
      await submit(page, "/audit");

      const blocked = page.getByRole("dialog", {
        name: "/audit needs a task of its own",
      });
      await expect(blocked).toContainText("acme");
      await expect(blocked).toContainText("house");
      await scanBothThemes(page);
      await blocked.getByRole("button", { name: "Cancel" }).click();
      await expect(blocked).toBeHidden();
      await expect(prompt(page)).toHaveValue("/audit");

      await page.keyboard.press("ControlOrMeta+Enter");
      await blocked
        .getByRole("button", { name: /^Start in a new task/u })
        .click();
      await expect(page).toHaveURL(STEP_IN_URL);
      const newTaskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
      expect(newTaskId).not.toBe(taskId);
      await openTaskView(page, newTaskId);
      await expect(
        labels(page).getByTitle("client=house, set by /audit", { exact: true }),
      ).toBeVisible();
      await openTaskView(page, taskId);
      await expect(acme).toBeVisible();
    },
    { home },
  );
});
