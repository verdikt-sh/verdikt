import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { reportedArgv } from "@repo/host/test/process-probe";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeClaudeState } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import {
  openFiles,
  reader,
  reloadWithTab,
  tab,
  taskDocumentRow,
  taskPanel,
} from "./reader-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import {
  nextClaudeStart,
  resumeButton,
  sessionTerminal,
} from "./session-screen.js";
import { terminalScreen } from "./terminal-screen.js";

const VARIANTS = ["first", "second"] as const;

const BY_PERSON = `description: Let two agents try, then keep one
version: 2
steps:
  - skill: research
    id: try
    then: goes-on
    foreach: |
      first
      second
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which version do you keep?
  - run: ./scripts/result.sh
    id: result
`;

const BY_SCRIPT = BY_PERSON.replace(
  "    ask: Which version do you keep?\n",
  "    ask: Which version do you keep?\n    notify: ./scripts/answer.sh\n",
);

const BY_JUDGE = BY_PERSON.replace(
  "  - choose:",
  `  - run: ./scripts/judge.sh
    id: judge
    outputs: { choice: { type: text } }
  - choose:`,
).replace(/    ask: .*\n/u, "    answer: ${{ steps.judge.outputs }}\n");

const FLOWS = { person: BY_PERSON, script: BY_SCRIPT, judge: BY_JUDGE };

const WAIT = `#!/bin/sh
while [ ! -f "$HOME/may-choose" ]; do sleep 0.1; done
`;

const SCRIPTS = {
  "answer.sh": `${WAIT}"$VERDIKT_COMMAND" flow answer --ask "$VERDIKT_ASK_ID" --choice second --by "@bot"
`,
  "judge.sh": `${WAIT}"$VERDIKT_COMMAND" output choice=second
`,
  "result.sh": `#!/bin/sh
cat notes.txt > "$HOME/result"
`,
};

const LARGE_WINDOW = { width: 1440, height: 900 };

const NARROW_WINDOW = { width: 1040, height: 720 };

type Chooser = keyof typeof FLOWS;

type Place = {
  home: ReturnType<typeof prepareTestHome>;
  root: string;
  userData: string;
};

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.setTimeout(120_000);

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
  writeFileSync(join(platform.root, "notes.txt"), "start\n");
  commitAll(platform.root, "add the notes");
  const home = prepareTestHome();
  homes.push(home.home);
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of Object.entries(FLOWS)) {
    writeFileSync(join(verdikt, "flows", `by-${name}.yaml`), flow);
  }
  for (const [name, body] of Object.entries(SCRIPTS)) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
  return {
    home,
    root: platform.root,
    userData: test.info().outputPath("user-data"),
  };
}

function terminal(page: Page): Locator {
  return sessionTerminal(page).locator(terminalScreen(page));
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function treeRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { name });
}

function group(page: Page): Locator {
  return treeRow(page, /^try · 2 variants/u);
}

function variantRow(page: Page, label: string): Locator {
  return treeRow(page, new RegExp(`^${label}, `, "u"));
}

function stepArea(page: Page): Locator {
  return page.getByRole("region", { name: "Step" });
}

function banner(page: Page): Locator {
  return page.getByRole("region", { name: "Variant not kept" });
}

function chips(page: Page): Locator {
  return taskPanel(page)
    .getByRole("group", { name: "Variants" })
    .getByRole("button");
}

function shot(page: Page, name: string) {
  return page.screenshot({
    path: test.info().outputPath(`${name}.png`),
    animations: "disabled",
  });
}

async function shotInBothThemes(page: Page, name: string): Promise<void> {
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await shot(page, `${name}-${scheme}`);
  }
}

async function resizeWindow(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(width, height);
  }, size);
  const page = await app.firstWindow();
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(size.width);
}

function runs(pid: number | undefined): boolean {
  if (pid === undefined) throw new Error("the agent reported no pid");
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function pidOf(at: number): number | undefined {
  return reportedArgv(fakeClaudeState())[at]?.pid;
}

function resultOf({ home }: Place): string {
  const file = join(home.home, "result");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

async function variantsPlay(page: Page): Promise<string> {
  let folder = "";
  for (const [at, label] of VARIANTS.entries()) {
    const { cwd } = await nextClaudeStart(at);
    await expect(variantRow(page, label)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(terminal(page)).toContainText("fake claude");
    writeFileSync(join(cwd, "notes.txt"), `${label}\n`);
    const [run = ""] = readdirSync(join(cwd, ".verdikt", "runs")).filter(
      (name) => !name.startsWith("."),
    );
    folder = `.verdikt/runs/${run}/try`;
    writeFileSync(join(cwd, folder, label, "plan.md"), `# Plan of ${label}\n`);
    if (at === 0) {
      await expect(group(page)).toHaveAttribute("aria-expanded", "true");
      await shot(page, "sidebar-while-the-variants-play");
    }
    await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
    const reply = "Done.\n\n<verdikt-step-done/>";
    await page.keyboard.type(
      `hook Stop ${JSON.stringify({ last_assistant_message: reply })}`,
    );
    await page.keyboard.press("Enter");
  }
  return folder;
}

async function openTheChanges(
  page: Page,
  { chooser, folder }: { chooser: Chooser; folder: string },
): Promise<void> {
  if (chooser === "judge") {
    await expect(treeRow(page, /^judge/u)).toBeVisible();
    await reloadWithTab(page, `${folder}/first/`);
    await expect(tab(page, "Changes")).toBeVisible();
    await reloadWithTab(page, `${folder}/second/plan.md`);
    await openFiles(page)
      .getByRole("tab", { name: /^plan\.md/u })
      .click();
  } else {
    await choiceCard(page)
      .getByRole("button", { name: /^Changes of first/u })
      .click();
    await choiceCard(page)
      .getByRole("button", { name: "plan.md of second" })
      .click();
  }
  await expect(openFiles(page).getByRole("tab")).toHaveCount(2);
  await expect(reader(page, "plan.md")).toContainText("Plan of second");
}

async function choose(
  page: Page,
  { home }: Place,
  chooser: Chooser,
): Promise<void> {
  if (chooser === "person") {
    await choiceCard(page).getByRole("radio", { name: "second" }).check();
    await choiceCard(page).getByRole("button", { name: "Keep second" }).click();
  } else {
    writeFileSync(join(home.home, "may-choose"), "");
  }
}

function play(
  chooser: Chooser,
  walk: (page: Page, app: ElectronApplication) => Promise<void>,
): Promise<Place> {
  const place = preparePlace();
  return withApp(
    place.userData,
    async (app) => {
      const page = await app.firstWindow();
      await resizeWindow(app, LARGE_WINDOW);
      await openNewTask(app, page);
      await addGitRepository(app, page, place.root);
      await prompt(page).fill(`/by-${chooser}`);
      await page.keyboard.press("ControlOrMeta+Enter");
      const folder = await variantsPlay(page);
      await openTheChanges(page, { chooser, folder });
      await choose(page, place, chooser);
      await expect.poll(() => resultOf(place)).toBe("second");
      await walk(page, app);
      return place;
    },
    { home: place.home },
  );
}

const CHOOSERS = [
  { chooser: "person", by: /by you, in the app · / },
  { chooser: "judge", by: /by judge · / },
  { chooser: "script", by: /by @bot through .*answer\.sh · / },
] as const;

for (const { chooser, by } of CHOOSERS) {
  test(`a choice made by a ${chooser} closes the tabs of the variants, turns off the conversation set aside, folds the group and says who chose`, async () => {
    await play(chooser, async (page, app) => {
      await expect(openFiles(page)).toHaveCount(0);
      await expect.poll(() => runs(pidOf(0))).toBe(false);
      expect(runs(pidOf(1))).toBe(true);
      await expect(group(page)).toHaveAttribute("aria-expanded", "false");
      await expect(group(page)).toContainText("second kept");
      await expect(variantRow(page, "first")).toHaveCount(0);

      await treeRow(page, /^pick/u).getByRole("link").click();
      await expect(
        page.getByRole("heading", { name: "Kept second" }),
      ).toBeVisible();
      await expect(stepArea(page)).toContainText(by);
      await expect(page.getByText("it is over")).toHaveCount(0);
      await expect(page.getByLabel("Answered")).toHaveCount(0);
      await expect(
        stepArea(page)
          .getByRole("list", { name: "Variants" })
          .getByRole("listitem"),
      ).toHaveText([/first\s*not kept/u, /second\s*kept/u]);
      await shotInBothThemes(page, `answered-${chooser}`);
      await resizeWindow(app, NARROW_WINDOW);
      await shot(page, `answered-${chooser}-narrow`);
      await resizeWindow(app, LARGE_WINDOW);

      const plan = taskDocumentRow(page, "plan.md");
      await expect(plan).toHaveText(/^plan\.md2/u);
      await plan.click();
      await expect(
        taskPanel(page).getByRole("combobox", { name: "Version" }),
      ).toHaveText("Run 1 · second");
      await expect(reader(page, "plan.md")).toContainText("Plan of second");
    });
  });
}

test("a variant set aside opens its conversation, which can be resumed, leads to its changes and from them to the other variant, and all of it holds after a relaunch", async () => {
  const place = await play("person", async (page, app) => {
    await group(page).click();
    await expect(group(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL(/\/steps\//u);
    await group(page).click();
    await expect(group(page)).toHaveAttribute("aria-expanded", "false");

    await treeRow(page, /^pick/u).getByRole("link").click();
    await stepArea(page)
      .getByRole("link", { name: /^first/u })
      .click();
    await expect(page).toHaveURL(/\/sessions\//u);
    await expect(banner(page)).toContainText(
      /first was not kept\s+The worktree holds second’s version\./u,
    );
    await expect(resumeButton(page)).toBeVisible();
    await expect(variantRow(page, "first")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await shotInBothThemes(page, "set-aside");

    await variantRow(page, "first").click({ button: "right" });
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "Resume",
      /^Mark as unread/u,
      "Show in the graph",
      "Archive session",
    ]);
    await shotInBothThemes(page, "variant-menu");
    await page.keyboard.press("Escape");

    await banner(page)
      .getByRole("button", { name: /^Changes of first/u })
      .click();
    await expect(chips(page)).toHaveText(["first", "second"]);
    await expect(taskPanel(page)).toContainText("+first");
    const said = await banner(page)
      .getByText("The worktree holds")
      .evaluate((text) => text.getClientRects().length);
    expect(said).toBe(1);
    await shotInBothThemes(page, "changes-after-the-choice");
    await chips(page).nth(1).click();
    await expect(chips(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await chips(page).nth(0).click();
    await expect(chips(page).nth(0)).toHaveAttribute("aria-pressed", "true");
    await banner(page)
      .getByRole("button", { name: /plan\.md/u })
      .click();
    await expect(reader(page, "plan.md")).toContainText("Plan of first");
    await resizeWindow(app, NARROW_WINDOW);
    await shotInBothThemes(page, "set-aside-narrow");
    await resizeWindow(app, LARGE_WINDOW);

    await resumeButton(page).click();
    await nextClaudeStart(2);
    await expect(resumeButton(page)).toHaveCount(0);
    await expect(terminal(page)).toContainText("fake claude");
    await expect(banner(page)).toContainText("second’s version");
    await variantRow(page, "first").click({ button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Turn off" }),
    ).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Rename" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await shot(page, "set-aside-resumed");
  });

  await withApp(
    place.userData,
    async (app) => {
      const page = await reopenApp(app);
      await resizeWindow(app, LARGE_WINDOW);
      await expect(banner(page)).toContainText("first was not kept");
      await expect(openFiles(page).getByRole("tab")).toHaveCount(2);
      await expect(group(page)).toHaveAttribute("aria-expanded", "true");
      await variantRow(page, "second").getByRole("link").click();
      await expect(banner(page)).toHaveCount(0);
      await treeRow(page, /^pick/u).getByRole("link").click();
      await expect(
        page.getByRole("heading", { name: "Kept second" }),
      ).toBeVisible();
      await expect(group(page)).toHaveAttribute("aria-expanded", "false");
      await shot(page, "after-a-relaunch");
    },
    { home: place.home },
  );
});
