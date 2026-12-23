import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pressNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const GREET = `description: Greet the reviewer
steps:
  - run: ./scripts/greet.sh
    id: greet
`;

const GREET_THEN_WAVE = `${GREET}  - run: ./scripts/wave.sh
    id: wave
`;

const OLD = `description: Say goodbye
steps:
  - run: ./scripts/goodbye.sh
    id: goodbye
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function repoOnItsRemote(): ScriptRepo {
  const platform = repoWithoutLaunch();
  put(platform.root, ".verdikt/flows/old.yaml", OLD);
  put(platform.root, "scripts/goodbye.sh", "#!/bin/sh\necho goodbye\n");
  commitAll(platform.root, "add the old flow");
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  return platform;
}

function flowRow(page: Page, token: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: token }) });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

test("the Flows tab marks a flow only on this computer New and one deleted here Deleted locally, and says why on hover", async () => {
  const platform = repoOnItsRemote();
  scratch.push(platform);
  put(platform.root, ".verdikt/flows/greet.yaml", GREET);
  put(platform.root, "scripts/greet.sh", "#!/bin/sh\necho hello\n");
  git(platform.root, "rm", "--quiet", ".verdikt/flows/old.yaml");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();

    await expect(flowRow(page, "/greet")).toContainText("greet.sh");
    await expect(flowRow(page, "/greet")).not.toContainText("./scripts");
    await expect(
      flowRow(page, "/greet").getByText("New", { exact: true }),
    ).toHaveAttribute(
      "title",
      "Only on this computer: not on the main branch of the remote yet.",
    );
    await expect(
      flowRow(page, "/old").getByText("Deleted locally"),
    ).toHaveAttribute(
      "title",
      "You deleted this flow on this computer. It is still on the main branch of the remote, and runs from there until you push.",
    );
    await scanBothThemes(page);
  });
});

test("a local flow launches with a script nobody committed, and Run again lists and runs a step added since with a script of its own", async () => {
  const platform = repoOnItsRemote();
  scratch.push(platform);
  put(platform.root, ".verdikt/flows/greet.yaml", GREET);
  put(platform.root, "scripts/greet.sh", "#!/bin/sh\necho hello\n");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await pressNewTask(app);
    await page.getByRole("option", { name: /^\/greet/u }).click();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /^Launch/u }).click();
    await page.getByRole("button", { name: "Trust and start" }).click();

    await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u);
    await expect(stepArea(page)).toContainText("hello");
    await expect(stepArea(page)).toContainText(/exit 0/u);

    put(platform.root, ".verdikt/flows/greet.yaml", GREET_THEN_WAVE);
    put(platform.root, "scripts/wave.sh", "#!/bin/sh\necho waved\n");
    await page.getByRole("button", { name: "Flow actions" }).click();
    await page
      .getByRole("menuitem", { name: /^Run again with the modified flow/u })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Compared with your local copy");
    await expect(
      dialog.getByRole("listitem").filter({ hasText: "wave" }),
    ).toContainText("runs again");
    await scanBothThemes(page);
    await dialog.getByRole("button", { name: "Start run 2" }).click();
    await page.getByRole("button", { name: "Trust and start" }).click();

    await expect(stepArea(page)).toContainText("waved");
  });
});
