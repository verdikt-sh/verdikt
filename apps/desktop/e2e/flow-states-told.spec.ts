import { mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { board, openBoard } from "./board-screen.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  flowOption,
  openNewTask,
  pressNewTask,
  prompt,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { connectedApp } from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const FLOWS = {
  outer: `description: Run a sub-flow, then one more script
steps:
  - flow: /inner
    id: child
  - run: ./scripts/after.sh
    id: after
`,
  inner: `description: End on a script that waits
steps:
  - run: ./scripts/wait.sh
    id: slow
`,
  asking: `description: Run a sub-flow that asks
steps:
  - flow: /question
    id: child
  - run: ./scripts/after.sh
    id: after
`,
  question: `description: Ask something
steps:
  - ask: Which way?
    id: way
`,
  parts: `description: Two variants, each in its own worktree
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
`,
} as const;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function platformRepo(): { root: string; gate: string } {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  return {
    root: platform.root,
    gate: join(dirname(platform.root), "slow-may-end"),
  };
}

function writePersonalFlows(home: string, gate: string): void {
  const verdikt = join(home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  for (const [name, body] of [
    ["wait.sh", `while [ ! -f '${gate}' ]; do sleep 0.1; done`],
    ["after.sh", "echo after"],
    ["part.sh", "exit 1"],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), `#!/bin/sh\n${body}\n`, {
      mode: 0o755,
    });
  }
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function flowBar(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

function shot(page: Page, name: string) {
  return page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function launch(
  app: ElectronApplication,
  page: Page,
  { root, gate, flow }: { root: string; gate: string; flow: string },
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  writePersonalFlows(await homeOf(app), gate);
  await prompt(page).fill(`/${flow}`);
  await page.keyboard.press("ControlOrMeta+Enter");
}

test("Pause on the last step of a sub-flow holds the parent before its next step, until Resume", async () => {
  const { root, gate } = platformRepo();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launch(app, page, { root, gate, flow: "outer" });
    await expect(stepArea(page)).toContainText("wait.sh");
    await flowBar(page).getByRole("button", { name: "Flow actions" }).click();
    await page.getByRole("menuitem", { name: /^Pause/u }).click();
    await expect(tasksTree(page)).toContainText("slow");
    await shot(page, "pause-asked");

    writeFileSync(gate, "");
    const after = tasksTree(page).getByRole("treeitem", { name: /^after/u });
    const resume = page.getByRole("button", { name: "Resume" });
    await expect(resume.or(after).first()).toBeVisible();
    await expect(page.getByText("The flow is paused")).toBeVisible();
    await expect(after).toHaveCount(0);
    await shot(page, "pause-held");

    await resume.first().click();
    await expect(after).toBeVisible();
    await shot(page, "pause-resumed");
  });
});

test("the board says a run waits when its sub-flow asks", async () => {
  const { root, gate } = platformRepo();
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.getByRole("link", { name: "Back to app" }).click();
      await launch(app, page, { root, gate, flow: "asking" });
      await expect(page.getByText("Which way?").first()).toBeVisible();
      await openBoard(page);
      const card = board(page)
        .getByTestId("card-activity")
        .filter({ hasText: "/asking" });
      await expect(card).toBeVisible();
      await expect(card).toContainText("child · waiting");
      await shot(page, "board-asks");
    },
    { env: server.env },
  );
});

test("a variant whose worktree is gone says why its script could not start", async () => {
  const { root, gate } = platformRepo();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await launch(app, page, { root, gate, flow: "parts" });
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry.first()).toBeVisible();
    await shot(page, "variant-failed");
    const lanes = git(root, "worktree", "list")
      .split("\n")
      .flatMap((line) => /^(\S+\.lanes\/\S+)/u.exec(line)?.[1] ?? []);
    await Promise.all(
      lanes.map((lane) => rm(lane, { recursive: true, force: true })),
    );
    await retry.first().click();
    await expect(page.getByText("The script could not start")).toBeVisible();
    await expect(stepArea(page)).toContainText(
      "The worktree of this lane is gone.",
    );
    await shot(page, "variant-not-started");
  });
});

test("New task at 800 px keeps the name of a flow with local changes readable", async () => {
  const { root } = platformRepo();
  const flows = join(root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  const names = ["parent", "question-first"];
  const text =
    "description: Say hello\nsteps:\n  - ask: Hello?\n    id: hello\n";
  for (const name of names) writeFileSync(join(flows, `${name}.yaml`), text);
  commitAll(root, "add flows");
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  for (const name of names) {
    writeFileSync(join(flows, `${name}.yaml`), text.replace("Hello?", "Hi?"));
  }
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, root);
    await pressNewTask(app);
    await page.setViewportSize({ width: 800, height: 600 });
    await expect(flowOption(page, "/parent")).toContainText("local changes");
    await shot(page, "new-task-800");
    for (const name of names) {
      const cut = await flowOption(page, `/${name}`)
        .getByTitle(`/${name}`)
        .evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(cut, name).toBeLessThanOrEqual(1);
    }
  });
});
