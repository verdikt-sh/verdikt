import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { worktreeOnceAdded } from "./created-task.js";
import { boxOf } from "./file-drop.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  flowOption,
  openNewTask,
  pressNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { nextClaudeStart } from "./session-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const WHOLE_TO_THE_PIXEL = 0.97;
const NARROW = { width: 800, height: 600 };

const PICKED = "${{ inputs.skill }}";

const PICK = `description: Runs the skill you pick at launch.
version: 2
inputs:
  skill: { type: skill, label: Skill to run, required: true }
steps:
  - skill: ${PICKED}
    id: work
    args: Go.
`;

const PICK_LATER = `description: Asks before it runs the skill you pick.
version: 2
inputs:
  skill: { type: skill, label: Skill to run, required: true }
steps:
  - ask: Ready?
    id: ready
  - skill: ${PICKED}
    id: work
    args: Go.
`;

const REFUSED = {
  "no-input": {
    text: `version: 2\nsteps:\n  - skill: ${PICKED}\n    id: work\n`,
    problem: `step 1 runs ${PICKED}, but the flow has no input "skill".`,
  },
  "wrong-type": {
    text: PICK.replace("type: skill", "type: text"),
    problem: `step 1 runs ${PICKED}, but the input "skill" is not of type: skill.`,
  },
  "may-be-empty": {
    text: PICK.replace(", required: true", ""),
    problem: `step 1 runs ${PICKED}, but the input "skill" may stay empty: give it required: true or a default:.`,
  },
  "no-id": {
    text: PICK.replace("    id: work\n", ""),
    problem: `step 1 runs ${PICKED}, a skill known only at launch: give the step an id:.`,
  },
  "sub-flow": {
    text: "version: 2\nsteps:\n  - flow: /pick retitle\n",
    problem:
      'step 1 runs /pick, which asks for a skill with its input "skill"; a sub-flow cannot ask for one.',
  },
} as const;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function putSkill(root: string, name: string, told: string): void {
  put(
    root,
    `.claude/skills/${name}/SKILL.md`,
    `---\ndescription: ${told}\n---\n${told}\n`,
  );
}

function repoWithFlows(flows: Readonly<Record<string, string>>): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  for (const [name, text] of Object.entries(flows)) {
    put(made.root, `.verdikt/flows/${name}.yaml`, text);
  }
  putSkill(made.root, "judge", "Compare the variants.");
  putSkill(made.root, "retitle", "Change the page title.");
  commitAll(made.root, "add the flows and the skills");
  return made;
}

async function openFlow(
  app: ElectronApplication,
  page: Page,
  token: string,
): Promise<Locator> {
  await pressNewTask(app);
  await flowOption(page, token).click();
  await page.keyboard.press("Enter");
  const form = page.getByRole("form", { name: `Inputs of ${token}` });
  await expect(form).toBeVisible();
  return form;
}

function field(form: Locator): Locator {
  return form.getByRole("button", { name: /^Skill to run: /u });
}

function skillList(page: Page): Locator {
  return page.getByRole("listbox", { name: "Skills" });
}

function group(page: Page, name: string): Locator {
  return skillList(page).getByRole("group", { name });
}

function steps(page: Page): Locator {
  return page.getByRole("list", { name: "Steps" });
}

function askBanner(page: Page): Locator {
  return page.getByRole("form", { name: "Answer the step" });
}

async function skillGivenTo(seen: number, name: string): Promise<string> {
  const { args } = await nextClaudeStart(seen);
  expect(args.at(-1)).toBe(`/verdikt-flow:${name} Go.`);
  const folder = args.find(
    (arg, at) =>
      args[at - 1] === "--plugin-dir" && !arg.endsWith("agent-plugin"),
  );
  return readFileSync(join(folder ?? "", "skills", name, "SKILL.md"), "utf8");
}

test("a flow asks which skill to run: a skill of the repo, then one of the user's own, each as it was at the launch though it is edited before its step starts", async () => {
  const platform = repoWithFlows({ "pick-later": PICK_LATER });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      putSkill(home, "notes", "Write my notes.");
      putSkill(home, "retitle", "My own way to change a title.");
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      let form = await openFlow(app, page, "/pick-later");
      await expect(field(form)).toBeFocused();
      await expect(field(form)).toHaveText("Choose a skill");
      await expect(steps(page)).toContainText("Skill you pick");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(form).toContainText("/pick-later needs its Skill to run.");
      await scanBothThemes(page);

      await page.keyboard.press("Enter");
      await expect(
        group(page, "This repository").getByRole("option"),
      ).toHaveText([/^\/judge/u, /^\/retitleChange the page title\./u]);
      await expect(group(page, "Your skills").getByRole("option")).toHaveText([
        /^\/notes/u,
        /^\/retitleMy own way/u,
      ]);
      await scanBothThemes(page);
      await page.keyboard.press("Escape");
      await expect(skillList(page)).toHaveCount(0);
      await expect(form).toBeVisible();
      await expect(field(form)).toBeFocused();

      await page.keyboard.press("Enter");
      await page.keyboard.type("ret");
      await expect(skillList(page).getByRole("option")).toHaveCount(2);
      await page.keyboard.press("Enter");
      await expect(field(form)).toHaveText("/retitleThis repository");
      await expect(field(form)).toBeFocused();
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(askBanner(page)).toContainText("Ready?");

      putSkill(platform.root, "retitle", "Edited after the launch.");
      await askBanner(page).getByRole("button", { name: "Continue" }).click();
      const ofRepo = await skillGivenTo(0, "retitle");
      expect(ofRepo).toContain("Change the page title.");
      expect(ofRepo).not.toContain("Edited");

      form = await openFlow(app, page, "/pick-later");
      await field(form).click();
      await group(page, "Your skills")
        .getByRole("option", { name: /^\/retitle/u })
        .click();
      await expect(field(form)).toHaveText("/retitleYour skills");
      await form.getByRole("button", { name: /^Launch/u }).click();
      await expect(askBanner(page)).toContainText("Ready?");

      putSkill(home, "retitle", "Edited after the launch.");
      await askBanner(page).getByRole("button", { name: "Continue" }).click();
      const own = await skillGivenTo(1, "retitle");
      expect(own).toContain("My own way to change a title.");
      expect(own).not.toContain("Edited");
    },
    { env: fakeClaude() },
  );
});

test("the picked skill edited in the worktree of the task lets the modified flow run again, and edited in the checkout it does not", async () => {
  const platform = repoWithFlows({ pick: PICK });
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const form = await openFlow(app, page, "/pick");
      await field(form).click();
      await skillList(page)
        .getByRole("option", { name: /^\/retitle/u })
        .click();
      await page.keyboard.press("ControlOrMeta+Enter");
      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      await focusTerminal(page);
      await typeHook(page, "Stop", { last_assistant_message: "Retitled." });

      const dialog = page.getByRole("dialog");
      const start = dialog.getByRole("button", { name: "Start run 2" });
      const again = page.getByRole("menuitem", {
        name: /^Run again with the modified flow/u,
      });
      const greyed = async () => {
        await page.getByRole("button", { name: "Flow actions" }).click();
        await expect(again).toContainText(
          "The flow has not changed since this run",
        );
        await expect(again).toBeDisabled();
        await page.keyboard.press("Escape");
        await expect(again).toHaveCount(0);
      };
      await greyed();
      putSkill(platform.root, "retitle", "Not in the task.");
      await greyed();

      const taskId = /\/tasks\/([\w-]+)\//u.exec(page.url())?.[1] ?? "";
      putSkill(
        worktreeOnceAdded(platform.root, taskId),
        "retitle",
        "Change the page title twice.",
      );
      await page.getByRole("button", { name: "Flow actions" }).click();
      await again.click();
      await expect(dialog.getByRole("listitem")).toContainText("runs again");
      await expect(start).toBeEnabled();
      await scanBothThemes(page);
      await start.click();

      await expect(skillGivenTo(1, "retitle")).resolves.toContain(
        "Change the page title twice.",
      );
    },
    { env: fakeClaude() },
  );
});

test("the Flows page shows a skill input and its step, and says why each flow that misuses one cannot start", async () => {
  const platform = repoWithFlows({
    pick: PICK,
    ...Object.fromEntries(
      Object.entries(REFUSED).map(([name, { text }]) => [name, text]),
    ),
  });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const flows = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Flows" });
      await flows.click();
      for (const [name, { problem }] of Object.entries(REFUSED)) {
        await expect(
          page.getByRole("listitem").filter({
            has: page.getByRole("link", { name: `/${name}` }),
          }),
        ).toContainText(problem);
      }
      await scanBothThemes(page);

      await page.getByRole("link", { name: /^\/pick/u }).click();
      await expect(page.getByRole("list", { name: "Inputs" })).toContainText(
        "Skill to runskillSkillRequired",
      );
      await expect(steps(page)).toContainText("Skill you pick");
      await scanBothThemes(page);
    },
    { env: fakeClaude() },
  );
});

test("the skills stay inside a window of 800 px, reached with the keys alone", async () => {
  const platform = repoWithFlows({ pick: PICK });
  for (let at = 1; at <= 12; at += 1) {
    putSkill(
      platform.root,
      `skill-${String(at)}`,
      "Does one thing. ".repeat(8),
    );
  }
  commitAll(platform.root, "add many skills");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await app.evaluate(({ BrowserWindow }, { width, height }) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
      }, NARROW);
      const form = await openFlow(app, page, "/pick");
      await field(form).click();
      const list = page.getByRole("dialog", { name: "Skill to run" });
      await expect(skillList(page).getByRole("option")).toHaveCount(14);

      await expect
        .poll(async () => {
          const box = await boxOf(list);
          return (
            box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= NARROW.width &&
            box.y + box.height <= NARROW.height
          );
        })
        .toBe(true);
      await page.keyboard.press("ArrowUp");
      await expect(
        skillList(page).getByRole("option", { selected: true }),
      ).toBeInViewport({ ratio: WHOLE_TO_THE_PIXEL });
      await page.keyboard.press("Enter");
      await expect(field(form)).toHaveText("/skill-9");
    },
    { env: fakeClaude() },
  );
});
