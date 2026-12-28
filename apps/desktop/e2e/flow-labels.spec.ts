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
  chooseFlowsFrom,
  flowOption,
  openNewTask,
  openTaskView,
  pressNewTask,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import { openAgainFromTheRow, runRow } from "./run-again-task.js";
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
  bill: `description: Bill a client
inputs:
  client: { type: text, required: true }
labels:
  client: \${{ inputs.client }}
steps:
  - run: ./scripts/bill.sh
    id: bill
`,
  vault: `description: Open the vault of a client
inputs:
  client: { type: text, required: true, label: Client }
  token: { type: text, required: true, secret: true, label: Token }
labels:
  client: \${{ inputs.client }}
steps:
  - run: ./scripts/report.sh
    id: vault
`,
} as const;

const SCRIPTS = {
  "identify.sh": `#!/bin/sh\n"$VERDIKT_COMMAND" output client=acme\n`,
  "report.sh": `#!/bin/sh\necho "reported"\n`,
  "bill.sh": `#!/bin/sh\ncat\n`,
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

function billedFor(page: Page, value: string): Locator {
  return labels(page).getByTitle(`client=${value}, set by /bill`, {
    exact: true,
  });
}

async function askedAgain(page: Page, token = "/bill"): Promise<Locator> {
  await openAgainFromTheRow(page);
  await page.getByRole("button", { name: "Start run 2" }).click();
  const again = page.getByRole("dialog", {
    name: `Run ${token} again with this task's client?`,
  });
  await expect(again).toBeVisible();
  return again;
}

async function billedForAcmeThenNova(
  app: ElectronApplication,
  page: Page,
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, repo.root);
  await submit(page, "/bill acme");
  await expect(page).toHaveURL(STEP_IN_URL);
  const taskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
  await openTaskView(page, taskId);
  await expect(billedFor(page, "acme")).toBeVisible();
  await changeClientToNova(page);
  return taskId;
}

async function changeClientToNova(page: Page): Promise<void> {
  await labels(page).getByRole("button", { name: "Add a label" }).click();
  await page
    .getByRole("dialog", { name: "Labels of the task" })
    .getByRole("combobox")
    .fill("client=nova");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(labels(page)).toContainText("nova");
}

test("a flow whose client alone changed runs again for the client of its task, once confirmed", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await billedForAcmeThenNova(app, page);

      const asked = await askedAgain(page);
      await scanBothThemes(page);
      await asked.getByRole("button", { name: "Cancel" }).click();
      await expect(asked).toBeHidden();
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(runRow(page, /run 2/u)).toHaveCount(0);

      const again = await askedAgain(page);
      await again
        .getByRole("button", { name: /^Run again with nova/u })
        .click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}/runs/`, "u"));
      await expect(page.getByRole("log")).toContainText(
        /"client":\s*\{"value":\s*"nova"/u,
        { timeout: 30_000 },
      );
      await openTaskView(page, taskId);
      await expect(labels(page)).toContainText("nova");
      await expect(labels(page)).not.toContainText("acme");
    },
    { home },
  );
});

test("a flow that runs again starts in a new task for the client of its run", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await billedForAcmeThenNova(app, page);

      const again = await askedAgain(page);
      await again.getByRole("button", { name: "Start in a new task" }).click();

      await expect(page).not.toHaveURL(new RegExp(taskId, "u"));
      await expect(page).toHaveURL(STEP_IN_URL);
      const newTaskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
      await openTaskView(page, newTaskId);
      await expect(billedFor(page, "acme")).toBeVisible();
      await openTaskView(page, taskId);
      await expect(labels(page)).toContainText("nova");
      await expect(labels(page)).not.toContainText("acme");
    },
    { home },
  );
});

function vaultForm(page: Page): Locator {
  return page.getByRole("form", { name: "Inputs of /vault" });
}

test("a run with a secret input starts in a new task from its form, once the secret is typed again", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo.root);
      await pressNewTask(app);
      await chooseFlowsFrom(page, /^Personal/u);
      await flowOption(page, "/vault").click();
      await page.getByRole("link", { name: /^Continue with \/vault/u }).click();
      const acme = vaultForm(page).getByLabel(/^Client/u);
      const token = vaultForm(page).getByLabel(/^Token/u);
      await acme.fill("acme");
      await token.fill("first-secret");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(STEP_IN_URL);
      const taskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
      await openTaskView(page, taskId);
      await expect(labels(page)).toContainText("acme");
      await changeClientToNova(page);

      const again = await askedAgain(page, "/vault");
      await again.getByRole("button", { name: "Start in a new task" }).click();

      await expect(vaultForm(page)).toBeVisible();
      await expect(page.getByText(/^Type Token again/u)).toBeVisible();
      await expect(acme).toHaveValue("acme");
      await expect(token).toHaveValue("");
      await expect(token).toBeFocused();
      await expect(page.getByText("first-secret")).toHaveCount(0);
      await scanBothThemes(page);

      await token.fill("second-secret");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(STEP_IN_URL);
      const newTaskId = STEP_IN_URL.exec(page.url())?.[1] ?? "";
      expect(newTaskId).not.toBe(taskId);
      await expect(page.getByRole("log")).toContainText("reported", {
        timeout: 30_000,
      });
      await openTaskView(page, newTaskId);
      await expect(
        labels(page).getByTitle("client=acme, set by /vault", { exact: true }),
      ).toBeVisible();
    },
    { home },
  );
});
