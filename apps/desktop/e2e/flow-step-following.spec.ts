import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskView,
  openTaskWork,
  prompt,
} from "./new-task-screen.js";
import {
  commitAll,
  launchLog,
  repoWithoutLaunch,
  type ScriptRepo,
  writeLaunch,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { claudeStarts, sessionTerminal } from "./session-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const QUIT_DELAYS_MS = [0, 200, 700, 1200] as const;

const FLOWS = {
  outer: `description: Run a sub-flow, then one more script
steps:
  - run: ./scripts/before.sh
    id: before
  - flow: /inner
    id: child
  - run: ./scripts/after.sh
    id: after
`,
  inner: `description: End on a script that waits
steps:
  - run: ./scripts/first.sh
    id: first
  - run: ./scripts/wait.sh
    id: shout
`,
  cut: `description: Run a script that takes its time between two others
steps:
  - run: ./scripts/before.sh
    id: before
  - run: ./scripts/wait.sh
    id: slow
  - run: ./scripts/after.sh
    id: after
`,
  alone: `description: Run one script that waits
steps:
  - run: ./scripts/wait.sh
    id: slow
`,
  split: `description: Run a sub-flow that starts on variants
steps:
  - flow: /counted
    id: child
  - run: ./scripts/after.sh
    id: after
`,
  counted: `description: Count each variant, then keep one
version: 2
steps:
  - run: ./scripts/count.sh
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
  agent: `description: Let an agent work between two scripts
steps:
  - run: ./scripts/before.sh
    id: before
  - skill: research
    then: goes-on
  - run: ./scripts/after.sh
    id: after
`,
  picked: `description: Build two ways side by side, then keep one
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
  - run: ./scripts/after.sh
    id: after
  - run: ./scripts/last.sh
    id: last
`,
  handed: `description: Build two ways side by side, then hand one to an agent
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
  - skill: research
    then: goes-on
  - run: ./scripts/last.sh
    id: last
`,
} as const;

const PART = `#!/bin/sh
echo "$VERDIKT_VARIANT" > "$VERDIKT_VARIANT.txt"
"$VERDIKT_COMMAND" output note=built
`;

const COUNT = `#!/bin/sh
echo "variant:$VERDIKT_VARIANT" >> "$HOME/played"
echo "$VERDIKT_VARIANT" > "part-$VERDIKT_VARIANT.txt"
"$VERDIKT_COMMAND" output note=built
`;

type Place = {
  home: ReturnType<typeof prepareTestHome>;
  root: string;
  gate: string;
};

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function preparePlace(): Place {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const skill = join(platform.root, ".claude", "skills", "research");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Do the research.\n");
  commitAll(platform.root, "add a skill");
  const home = prepareTestHome();
  homes.push(home.home);
  const gate = join(dirname(platform.root), "slow-may-end");
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  const wait = `echo "waiting"
while [ ! -f '${gate}' ]; do sleep 0.1; done
echo "HELLO"`;
  for (const [name, body] of [
    ["before.sh", `#!/bin/sh\necho "before ran"\n`],
    ["first.sh", `#!/bin/sh\necho "first ran"\n`],
    ["wait.sh", `#!/bin/sh\n${wait}\n`],
    ["after.sh", playedScript("after")],
    ["last.sh", playedScript("last")],
    ["part.sh", PART],
    ["count.sh", COUNT],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
  return { home, root: platform.root, gate };
}

function playedScript(name: string): string {
  return `#!/bin/sh
sleep 1
echo "${name}" >> "$HOME/played"
echo "${name} ran with $(ls *.txt 2>/dev/null | tr '\\n' ' ')"
`;
}

function played({ home }: Place): string[] {
  const file = join(home.home, "played");
  return existsSync(file)
    ? readFileSync(file, "utf8").trimEnd().split("\n")
    : [];
}

function tasksTree(page: Page): Locator {
  return page.getByRole("tree", { name: "Tasks" });
}

function stepRow(page: Page, name: RegExp, level = 3): Locator {
  return tasksTree(page).getByRole("treeitem", { level, name });
}

function runRow(page: Page): Locator {
  return tasksTree(page).getByRole("treeitem", { level: 2, name: /^Flow \//u });
}

function runCard(page: Page): Locator {
  return page.getByRole("region", { name: "Flow run" });
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function flowBar(page: Page): Locator {
  return page.getByRole("region", { name: "Flow", exact: true });
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function stoppedBanner(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: /^Step/u });
}

function shot(page: Page, name: string) {
  return page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

function lanesOf(repo: string): string[] {
  return git(repo, "worktree", "list")
    .split("\n")
    .filter((line) => line.includes(".lanes"));
}

async function launch(
  app: ElectronApplication,
  page: Page,
  {
    root,
    flow,
    trustsLaunch = false,
  }: { root: string; flow: keyof typeof FLOWS; trustsLaunch?: boolean },
): Promise<string> {
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await prompt(page).fill(`/${flow}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  if (trustsLaunch) {
    await page.getByRole("button", { name: "Trust and start" }).click();
  }
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/(?:runs|sessions)\//u);
  return /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
}

async function turnOff(page: Page, taskId: string): Promise<void> {
  await openTaskView(page, taskId);
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Turn on", exact: true }),
  ).toBeVisible();
}

async function agentEnds(page: Page): Promise<void> {
  await expectTerminalText(page, "fake claude");
  await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
  const reply = "Done.\n\n<verdikt-step-done/>";
  await page.keyboard.type(
    `hook Stop ${JSON.stringify({ last_assistant_message: reply })}`,
  );
  await page.keyboard.press("Enter");
}

async function keepThenQuit(
  place: Place,
  userData: string,
  {
    delayMs,
    paused,
    flow = "picked",
  }: { delayMs: number; paused: boolean; flow?: "picked" | "handed" },
): Promise<string> {
  return withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await launch(app, page, {
        root: place.root,
        flow,
      });
      await expect(choiceCard(page)).toContainText("Which part goes on?");
      await choiceCard(page).getByRole("radio", { name: "api" }).check();
      if (paused) {
        await flowBar(page)
          .getByRole("button", { name: "Flow actions" })
          .click();
        await page.getByRole("menuitem", { name: /^Pause/u }).click();
        await flowBar(page)
          .getByRole("button", { name: "Flow actions" })
          .click();
        await expect(
          page.getByRole("menuitem", { name: /^Resume/u }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await choiceCard(page).getByRole("button", { name: "Keep api" }).click();
      await sleep(delayMs);
      return taskId;
    },
    { home: place.home },
  );
}

for (const delayMs of QUIT_DELAYS_MS) {
  test(`quitting ${String(delayMs)} ms after Keep loses nothing: the next start keeps the variant, turns the task on and takes the run to its end`, async () => {
    const place = preparePlace();
    const userData = test.info().outputPath("user-data");
    const taskId = await keepThenQuit(place, userData, {
      delayMs,
      paused: false,
    });
    expect(played(place)).toEqual([]);
    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await openTaskView(page, taskId);
        await expect(runCard(page)).toContainText("Done");
        await expect(
          page.getByRole("button", {
            name: "Turn off",
            exact: true,
          }),
        ).toBeVisible();
        await shot(page, "run-done");
        expect(played(place)).toEqual(["after", "last"]);
        await expect.poll(() => lanesOf(place.root)).toEqual([]);
      },
      { home: place.home },
    );
  });

  test(`quitting ${String(delayMs)} ms after Keep on a paused run leaves it paused, until Resume takes it to its end`, async () => {
    const place = preparePlace();
    const userData = test.info().outputPath("user-data");
    const taskId = await keepThenQuit(place, userData, {
      delayMs,
      paused: true,
    });
    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await openTaskView(page, taskId);
        await expect(runCard(page)).toContainText("Paused");
        await expect.poll(() => lanesOf(place.root)).toEqual([]);
        await expect(
          page.getByRole("button", { name: "Turn on", exact: true }),
        ).toBeVisible();
        expect(played(place)).toEqual([]);
        await shot(page, "run-paused");
        await page.getByRole("button", { name: "Resume" }).first().click();
        await expect(runRow(page)).toContainText("done");
        await expect(stepRow(page, /^last/u)).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await shot(page, "run-resumed");
        expect(played(place)).toEqual(["after", "last"]);
      },
      { home: place.home },
    );
  });
}

test("quitting just after Keep, as the agent of the next step starts, starts that agent again and takes the run to its end", async () => {
  const place = preparePlace();
  const userData = test.info().outputPath("user-data");
  const taskId = await keepThenQuit(place, userData, {
    delayMs: 1200,
    paused: false,
    flow: "handed",
  });
  const seen = claudeStarts().length;
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expect.poll(() => claudeStarts().length).toBeGreaterThan(seen);
      await openTaskView(page, taskId);
      await stepRow(page, /research/u)
        .getByRole("link")
        .click();
      await agentEnds(page);
      await expect(runRow(page)).toContainText("done");
      await shot(page, "agent-goes-on");
      expect(played(place)).toEqual(["last"]);
    },
    { home: place.home },
  );
});

test("the page goes on to the next step of the flow when the sub-flow it shows ends, and stays on that sub-step when it is opened later", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await launch(app, page, { root: place.root, flow: "outer" });
      await expect(stepArea(page)).toContainText("wait.sh");
      await expect(stepArea(page)).toContainText("waiting");
      await shot(page, "sub-flow-last-step");
      writeFileSync(place.gate, "");

      await expect(stepArea(page)).toContainText("after ran");
      await expect(runRow(page)).toContainText("done");
      await expect(stepRow(page, /^after/u)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await shot(page, "sub-flow-followed");

      await stepRow(page, /^child/u)
        .locator("[data-chevron]")
        .click();
      await stepRow(page, /^shout/u, 4)
        .getByRole("link")
        .click();
      await expect(stepArea(page)).toContainText("HELLO");
      const shown = page.url();
      await sleep(1500);
      expect(page.url()).toBe(shown);
      await shot(page, "sub-flow-reopened");
    },
    { home: place.home },
  );
});

test("a sub-flow that starts on variants runs its script once per variant, and never outside one", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await launch(app, page, { root: place.root, flow: "split" });
      await expect(choiceCard(page)).toContainText("Which part goes on?");
      await shot(page, "sub-flow-variants");
      expect(played(place).toSorted()).toEqual(["variant:api", "variant:ui"]);
      await choiceCard(page).getByRole("radio", { name: "api" }).check();
      await choiceCard(page).getByRole("button", { name: "Keep api" }).click();
      await expect(runRow(page)).toContainText("done");
      expect(played(place).toSorted()).toEqual([
        "after",
        "variant:api",
        "variant:ui",
      ]);
    },
    { home: place.home },
  );
});

test("the page of a script step opened while launch.sh holds it back shows its log as soon as it starts", async () => {
  const place = preparePlace();
  const go = join(dirname(place.root), "launch-may-end");
  writeLaunch(
    place.root,
    `#!/bin/sh\necho "getting ready"\nwhile [ ! -f '${go}' ]; do sleep 0.1; done\n`,
  );
  commitAll(place.root, "add launch.sh");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await launch(app, page, {
        root: place.root,
        flow: "alone",
        trustsLaunch: true,
      });
      await openTaskWork(page, taskId);
      await expect(launchLog(page)).toContainText("getting ready");
      await stepRow(page, /^slow/u).getByRole("link").click();
      await expect(page).toHaveURL(/\/runs\/[\w-]+\/steps\/0$/u);
      const shown = page.url();
      await sleep(1500);
      await expect(page.getByText("waiting", { exact: true })).toHaveCount(0);
      await shot(page, "script-held-back");

      writeFileSync(go, "");
      await expect(stepArea(page)).toContainText("waiting");
      await shot(page, "script-log-live");
      writeFileSync(place.gate, "");
      await expect(stepArea(page)).toContainText("HELLO");
      await expect(runRow(page)).toContainText("done");
      expect(page.url()).toBe(shown);
      await shot(page, "script-log-ended");
    },
    { home: place.home },
  );
});

test("Turn off during a script stops its step, whose log stays, and Retry takes the run to its end", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await launch(app, page, { root: place.root, flow: "cut" });
      await expect(stepArea(page)).toContainText("waiting");
      await turnOff(page, taskId);
      await stepRow(page, /^slow/u).getByRole("link").click();
      await expect(stoppedBanner(page)).toContainText("Step 2 was stopped");
      await expect(
        stoppedBanner(page).getByRole("button", { name: "Skip" }),
      ).toBeVisible();
      await expect(stepArea(page)).toContainText("waiting");
      await expect(stepArea(page)).toContainText("Stopped before it ended.");
      await expect(page.getByText(/failed/iu)).toHaveCount(0);
      await shot(page, "script-stopped");

      writeFileSync(place.gate, "");
      await stoppedBanner(page).getByRole("button", { name: "Retry" }).click();
      await expect(stepArea(page)).toContainText("after ran");
      await expect(runRow(page)).toContainText("done");
      await shot(page, "script-retried");
    },
    { home: place.home },
  );
});

test("Turn off during an agent step stops it, and Retry takes the run to its end", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const taskId = await launch(app, page, {
        root: place.root,
        flow: "agent",
      });
      await expect(page).toHaveURL(/\/tasks\/[\w-]+\/sessions\/[\w-]+$/u);
      await expect.poll(() => claudeStarts()).toHaveLength(1);
      await expectTerminalText(page, "fake claude");
      await turnOff(page, taskId);
      await stepRow(page, /research/u)
        .getByRole("link")
        .click();
      await expect(stoppedBanner(page)).toContainText("Step 2 was stopped");
      await shot(page, "session-stopped");

      await stoppedBanner(page).getByRole("button", { name: "Retry" }).click();
      await expect.poll(() => claudeStarts()).toHaveLength(2);
      await agentEnds(page);
      await expect(stepArea(page)).toContainText("after ran");
      await expect(runRow(page)).toContainText("done");
      await shot(page, "session-retried");
    },
    { home: place.home },
  );
});
