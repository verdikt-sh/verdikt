import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { boxOf } from "./file-drop.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  chooseBranch,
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

const STEP_URL = /\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u;
const SESSION_URL = /\/tasks\/[\w-]+\/sessions\/[\w-]+$/u;
const NARROW = { width: 800, height: 600 };

const GREET = `description: Greets someone
inputs:
  name: { type: text, required: true, suggest: ./scripts/names.sh }
  count: { type: number, default: 2 }
steps:
  - run: ./scripts/greet.sh
    id: greet
`;

const NAMES = `#!/bin/sh
echo '[{"value":"Ada","label":"Ada (suggested)"},{"value":"Grace","label":"Grace (suggested)"},{"value":"Linus","label":"Linus (suggested)"},{"value":"Margaret","label":"Margaret (suggested)"}]'
`;

const SAY = `description: Says a word
inputs:
  request: { type: prompt, required: true, label: Request }
  short: { type: text }
  token: { type: prompt, secret: true }
steps:
  - skill: say-word
    args: "\${{ inputs.request }}"
`;

const TALK = `description: Talks about the text
steps:
  - skill: say-word
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function putSkill(root: string, name: string, description: string): void {
  put(
    root,
    `.claude/skills/${name}/SKILL.md`,
    `---\ndescription: ${description}\n---\n`,
  );
}

function repoWith(files: Record<string, string>): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  for (const [path, text] of Object.entries(files)) put(made.root, path, text);
  return made;
}

function repoWithGreet(): ScriptRepo {
  const made = repoWith({
    ".verdikt/flows/greet.yaml": GREET,
    "scripts/names.sh": NAMES,
    "scripts/greet.sh": '#!/bin/sh\necho "hello from $(cat)"\n',
  });
  commitAll(made.root, "greet");
  return made;
}

function repoWithSay(): ScriptRepo {
  const made = repoWith({
    ".verdikt/flows/say.yaml": SAY,
    ".verdikt/flows/talk.yaml": TALK,
  });
  putSkill(made.root, "say-word", "Follow the request, then say a word.");
  commitAll(made.root, "say");
  git(made.root, "checkout", "--quiet", "-b", "fruits");
  putSkill(made.root, "second-word", "Adds a fruit to the reply.");
  commitAll(made.root, "add a skill");
  git(made.root, "checkout", "--quiet", "main");
  return made;
}

async function openFlow(
  app: ElectronApplication,
  page: Page,
  { token, branch = null }: { token: string; branch?: string | null },
): Promise<Locator> {
  await pressNewTask(app);
  if (branch !== null) {
    await chooseBranch(page, branch);
  }
  await flowOption(page, token).click();
  await page.keyboard.press("Enter");
  const form = page.getByRole("form", { name: `Inputs of ${token}` });
  await expect(form).toBeVisible();
  return form;
}

async function resize(
  app: ElectronApplication,
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(size.width);
}

function suggestions(page: Page): Locator {
  return page.getByRole("listbox", { name: "Suggestions" });
}

function skillList(page: Page): Locator {
  return page.getByRole("listbox", { name: "Skills" });
}

function skillNames(page: Page): Locator {
  return skillList(page).getByRole("option").locator(".font-mono");
}

async function expectInside(list: Locator, size: typeof NARROW): Promise<void> {
  const box = await boxOf(list);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
}

test("the suggestions of an input wait for its scripts to be approved, then open on a click and are chosen with the mouse or the keys alone, without launching", async () => {
  const platform = repoWithGreet();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    let form = await openFlow(app, page, { token: "/greet" });
    let name = form.getByLabel(/^name/u);
    await expect(name).toBeFocused();
    await name.click();
    await expect(form).toContainText(
      "Values are proposed once you approve the scripts of this flow.",
    );
    await expect(suggestions(page)).toHaveCount(0);
    await scanBothThemes(page);
    await page.keyboard.type("Nobody");
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.getByRole("button", { name: "Trust and start" }).click();
    await expect(page).toHaveURL(STEP_URL);

    form = await openFlow(app, page, { token: "/greet" });
    name = form.getByLabel(/^name/u);
    await expect(name).toBeFocused();
    await expect(suggestions(page)).toHaveCount(0);
    const address = page.url();

    await name.click();
    await expect(suggestions(page).getByRole("option")).toHaveText([
      "Ada (suggested)",
      "Grace (suggested)",
      "Linus (suggested)",
      "Margaret (suggested)",
    ]);
    const field = await boxOf(name);
    await expect
      .poll(async () => (await boxOf(suggestions(page))).y)
      .toBeCloseTo(field.y + field.height + 4, 0);
    const list = await boxOf(suggestions(page));
    expect(list.x).toBeCloseTo(field.x, 0);
    expect(list.width).toBeCloseTo(field.width, 0);
    await scanBothThemes(page);

    await suggestions(page)
      .getByRole("option", { name: /^Grace/u })
      .click();
    await expect(name).toHaveValue("Grace");
    await expect(name).toBeFocused();
    await expect(suggestions(page)).toHaveCount(0);

    await name.fill("");
    await page.keyboard.type("li");
    await expect(suggestions(page).getByRole("option")).toHaveText([
      "Linus (suggested)",
    ]);
    await page.keyboard.press("Escape");
    await expect(suggestions(page)).toHaveCount(0);
    await expect(form).toBeVisible();
    await expect(name).toHaveValue("li");

    await page.keyboard.press("ArrowDown");
    await expect(
      suggestions(page).getByRole("option", { selected: true }),
    ).toHaveText("Linus (suggested)");
    await page.keyboard.press("Enter");
    await expect(name).toHaveValue("Linus");
    await expect(suggestions(page)).toHaveCount(0);
    expect(page.url()).toBe(address);

    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(STEP_URL);
    await expect(page.getByRole("region", { name: "Step" })).toContainText(
      "Linus",
    );
  });
});

test("a prompt input lists the skills of the start branch, then the user's own, and the launched step is given the one inserted", async () => {
  const platform = repoWithSay();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await homeOf(app);
      putSkill(home, "secure-endpoint", "Put a lock on it.");
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      let form = await openFlow(app, page, { token: "/say" });
      await expect(form.getByLabel(/^Request/u)).toBeFocused();
      await page.keyboard.type("Use /");
      await expect(skillNames(page)).toHaveText([
        "/say-word",
        "/secure-endpoint",
      ]);

      await page.keyboard.press("Escape");
      await expect(skillList(page)).toHaveCount(0);
      await expect(form).toBeVisible();

      form = await openFlow(app, page, { token: "/say", branch: "fruits" });
      const request = form.getByLabel(/^Request/u);
      await expect(request).toHaveValue("Use /");
      await page.keyboard.type("sec");
      await expect(skillNames(page)).toHaveText([
        "/second-word",
        "/secure-endpoint",
      ]);
      await expect(
        skillList(page).getByRole("group", {
          name: "This repository .claude/skills/",
        }),
      ).toContainText("Adds a fruit to the reply.");
      await expect(
        skillList(page).getByRole("group", {
          name: "Your skills ~/.claude/skills/",
        }),
      ).toContainText("Put a lock on it.");
      await scanBothThemes(page);

      await page.keyboard.press("Tab");
      await expect(request).toHaveValue("Use /second-word ");
      await expect(request).toBeFocused();
      await expect(form.locator("[data-skill]")).toHaveText("/second-word");
      await page.keyboard.type("and name one colour.");
      await scanBothThemes(page);

      for (const other of [/^short/u, /^token/u]) {
        await form.getByLabel(other).focus();
        await page.keyboard.type("/");
        await expect(skillList(page)).toHaveCount(0);
        await page.keyboard.press("Backspace");
      }

      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(SESSION_URL);
      const { args } = await nextClaudeStart(0);
      expect(args.join("\n")).toContain(
        "Use /second-word and name one colour.",
      );
    },
    { env: fakeClaude() },
  );
});

test("the text a flow takes at launch lists the skills too, and Enter inserts one without launching", async () => {
  const platform = repoWithSay();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const form = await openFlow(app, page, { token: "/talk" });
      const address = page.url();

      await page.keyboard.type("Then /say");
      await expect(skillNames(page)).toHaveText(["/say-word"]);
      await page.keyboard.press("Enter");

      await expect(form.getByRole("textbox")).toHaveValue("Then /say-word ");
      await expect(form.locator("[data-skill]")).toHaveText("/say-word");
      expect(page.url()).toBe(address);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("both lists stay inside a window of 800 px, and leave with the field they hang on", async () => {
  const greet = repoWithGreet();
  put(
    greet.root,
    ".verdikt/flows/say.yaml",
    `description: Says a word\ninputs:\n${["one", "two", "three"].map((name) => `  ${name}: { type: prompt }\n`).join("")}steps:\n  - skill: skill-1\n`,
  );
  for (let at = 1; at <= 12; at += 1) {
    putSkill(greet.root, `skill-${String(at)}`, "Does one thing. ".repeat(8));
  }
  commitAll(greet.root, "add many skills");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, greet.root);
      let form = await openFlow(app, page, { token: "/greet" });
      await page.keyboard.type("x");
      await page.keyboard.press("ControlOrMeta+Enter");
      await page.getByRole("button", { name: "Trust and start" }).click();
      await expect(page).toHaveURL(STEP_URL);
      await resize(app, page, NARROW);

      form = await openFlow(app, page, { token: "/greet" });
      await form.getByLabel(/^name/u).click();
      await expect(suggestions(page)).toBeVisible();
      await expectInside(suggestions(page), NARROW);

      form = await openFlow(app, page, { token: "/say" });
      for (const name of [/^one/u, /^three/u]) {
        await form.getByLabel(name).focus();
        await page.keyboard.type("/");
        await expect(skillList(page)).toBeInViewport({ ratio: 1 });
        await expectInside(skillList(page), NARROW);
        await page.keyboard.press("ArrowUp");
        await expect(
          skillList(page).getByRole("option", { selected: true }),
        ).toBeInViewport({ ratio: 1 });
      }

      await form.getByLabel(/^three/u).hover();
      await page.mouse.wheel(0, -2000);
      await expect(skillList(page)).toHaveCount(0);
      await expect(form).toBeVisible();
    },
    { env: fakeClaude() },
  );
});
