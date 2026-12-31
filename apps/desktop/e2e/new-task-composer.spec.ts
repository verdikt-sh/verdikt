import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { boxOf, dragFileOver } from "./file-drop.js";
import { createGitRepo } from "./git-repo.js";
import { settledAtLoad, hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import {
  addRepository,
  fakeClaude,
  heading,
  menuButton,
  NEW_TASK_URL,
  newTaskLink,
  openNewTask,
  outsideAnyRepo,
  pressWithCommand,
  prompt,
  removeScratch,
  scanBothThemes,
} from "./new-task-screen.js";

test.afterEach(removeScratch);

function writeSkills(
  skillsFolder: string,
  skills: Record<string, string>,
): void {
  for (const [folder, text] of Object.entries(skills)) {
    mkdirSync(join(skillsFolder, folder), { recursive: true });
    writeFileSync(join(skillsFolder, folder, "SKILL.md"), text);
  }
}

function skillList(page: Page): Locator {
  return page.getByRole("listbox", { name: "Skills" });
}

function skillNames(page: Page): Locator {
  return skillList(page).getByRole("option").locator(".font-mono");
}

function skillMarks(page: Page): Locator {
  return page.locator("[data-slot=input-group-mirror] [data-skill]");
}

async function addPlatform(
  app: ElectronApplication,
  page: Page,
  repo: string,
): Promise<void> {
  await addRepository(app, page, repo);
  await expect(menuButton(page, "Repository")).toHaveAccessibleName(
    "Repository: platform main",
  );
}

test("/ lists the skills of the repo and of the home folder, filters as it is typed, and ↵, Tab and Esc do what they say", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  writeSkills(join(repo, ".claude", "skills"), {
    planning:
      "---\nname: create-plan\ndescription: Write a phased plan.\n---\n# Plan\n",
    tdd: "---\ndescription: The project's TDD.\n---\n",
    "write-docs": "Write the docs.\n",
    internal: "---\nname: internal\nuser-invocable: false\n---\nHidden.\n",
  });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await app.evaluate(({ app: electron }) =>
        electron.getPath("home"),
      );
      writeSkills(join(home, ".claude", "skills"), {
        tdd: "---\ndescription: Red, then green.\n---\n",
        "research-codebase": "---\ndescription: Map the code.\n---\n",
      });
      await openNewTask(app, page);
      await addPlatform(app, page, repo);
      await prompt(page).focus();

      await page.keyboard.type("/");

      await expect(skillList(page)).toBeVisible();
      await expect(skillList(page)).toContainText(
        "This repository .claude/skills/↵ or Tab to insert",
      );
      await expect(skillNames(page)).toHaveText([
        "/create-plan",
        "/write-docs",
        "/research-codebase",
        "/tdd",
      ]);
      await expect(
        skillList(page)
          .getByRole("group", { name: "Your skills ~/.claude/skills/" })
          .getByRole("option"),
      ).toHaveCount(2);
      await expect(skillList(page).getByRole("option").nth(3)).toContainText(
        "Red, then green.",
      );
      await expect(
        skillList(page).getByRole("option", { selected: true }),
      ).toHaveText(/^\/create-plan/u);
      await scanBothThemes(page);
      await expect(prompt(page)).toBeFocused();
      await expect(skillList(page)).toBeVisible();

      await page.keyboard.type("re");
      await expect(skillNames(page)).toHaveText([
        "/create-plan",
        "/research-codebase",
      ]);
      await page.keyboard.press("ArrowDown");
      await expect(
        skillList(page).getByRole("option", { selected: true }),
      ).toHaveText(/^\/research-codebase/u);
      await page.keyboard.press("ArrowUp");
      await expect(
        skillList(page).getByRole("option", { selected: true }),
      ).toHaveText(/^\/create-plan/u);
      await page.keyboard.press("Enter");
      await expect(prompt(page)).toHaveValue("/create-plan ");
      await expect(skillList(page)).toHaveCount(0);

      await page.keyboard.type("/wri");
      await page.keyboard.press("Tab");
      await expect(prompt(page)).toHaveValue("/create-plan /write-docs ");
      await expect(prompt(page)).toBeFocused();

      await page.keyboard.type("/");
      await expect(skillList(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(skillList(page)).toHaveCount(0);
      await expect(heading(page)).toBeVisible();
      await expect(prompt(page)).toHaveValue("/create-plan /write-docs /");
    },
    { env: fakeClaude() },
  );
});

test("/ lists the launchable flows of the repo and of the home folder before the skills, with their steps, and ↵ and Tab insert a flow's token", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  writeSkills(join(repo, ".claude", "skills"), {
    research: "Map the code.\n",
    implement: "Build it test-first.\n",
  });
  const flows = join(repo, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(
    join(flows, "ship-feature.yaml"),
    "description: Research, then build.\nsteps:\n  - skill: research\n    then: goes-on\n  - skill: implement\n",
  );
  writeFileSync(
    join(flows, "broken.yaml"),
    "steps:\n  - skill: deploy-everything\n",
  );
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const home = await app.evaluate(({ app: electron }) =>
        electron.getPath("home"),
      );
      const personal = join(home, ".verdikt", "flows");
      mkdirSync(personal, { recursive: true });
      writeFileSync(
        join(personal, "quick.yaml"),
        "steps:\n  - skill: implement\n",
      );
      await openNewTask(app, page);
      await addPlatform(app, page, repo);
      await prompt(page).focus();

      await page.keyboard.type("/");

      const menu = page.getByRole("listbox", { name: "Flows and skills" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("option").locator(".font-mono")).toHaveText([
        "/quick",
        "/ship-feature",
        "/implement",
        "/research",
      ]);
      await expect(menu).toContainText("Flows↵ or Tab to insert");
      await expect(menu.getByRole("option").nth(1)).toContainText(
        "Research, then build. · 2 steps",
      );
      await expect(menu.getByRole("option").nth(0)).toContainText("1 step");
      await expect(menu).not.toContainText("/broken");
      await scanBothThemes(page);
      await expect(prompt(page)).toBeFocused();

      await page.keyboard.type("ship");
      await page.keyboard.press("Enter");
      await expect(prompt(page)).toHaveValue("/ship-feature ");

      await prompt(page).fill("");
      await page.keyboard.type("/qu");
      await page.keyboard.press("Tab");
      await expect(prompt(page)).toHaveValue("/quick ");
      await expect(skillMarks(page)).toHaveText(["/quick"]);
    },
    { env: fakeClaude() },
  );
});

test("⌘N shows New task from a task with no host call on its path while the repo has skills, and / lists them, those of CLAUDE_CONFIG_DIR included", async () => {
  const userData = test.info().outputPath("user-data");
  const repo = createGitRepo(outsideAnyRepo("platform"));
  writeSkills(join(repo, ".claude", "skills"), {
    tdd: "Red, then green.\n",
  });
  const config = outsideAnyRepo("claude-config");
  writeSkills(join(config, "skills"), { deploy: "Ship it.\n" });
  const env = fakeClaude();
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addPlatform(app, page, repo);
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await watchHostCalls(app);
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
      await expect
        .poll(() =>
          settledAtLoad(page, [
            "task.list",
            "repo.list",
            "preference.get",
            "agentProvider.list",
            "agentProvider.find",
            "agentProvider.models",
            "flow.groups",
            "skill.list",
            "flow.list",
            "flow.findLaunchScript",
            "document.list",
            "document.listFiles",
            "comment.countOpen",
            "openIn.list",
          ]),
        )
        .toBe(true);
      const before = await hostCalls(page);

      await openNewTask(app, page);
      await page.waitForTimeout(500);
      expect(await hostCalls(page)).toEqual(before);

      await page.keyboard.type("/");

      await expect(skillNames(page)).toHaveText(["/tdd", "/deploy"]);
      await page.keyboard.type("de");
      await expect(skillNames(page)).toHaveText(["/deploy"]);
      const added = (await hostCalls(page))
        .slice(before.length)
        .map((call) => call.procedure);
      expect(
        added.filter((procedure) => procedure === "repo.fetchAhead"),
      ).toHaveLength(1);
      const read = added.filter((procedure) => procedure !== "repo.fetchAhead");
      expect(read.length).toBeGreaterThan(0);
      expect(
        read.every((procedure) =>
          ["skill.list", "flow.list"].includes(procedure),
        ),
      ).toBe(true);
    },
    { env: { ...env, CLAUDE_CONFIG_DIR: config }, seed: mockupTasks(60) },
  );
});

test("a known skill is marked in the prompt, a path or an unknown name is not, and the mark comes back after Settings and a reload", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  writeSkills(join(repo, ".claude", "skills"), {
    "create-plan": "---\ndescription: Write a phased plan.\n---\n",
    tdd: "Red, then green.\n",
  });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addPlatform(app, page, repo);
      await prompt(page).focus();

      await page.keyboard.type("/cre");
      await expect(skillList(page)).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.type(
        "Rate limit, /unknown /Users/me/tdd from ~/Downloads/x.md ",
      );

      const DRAFT =
        "/create-plan Rate limit, /unknown /Users/me/tdd from ~/Downloads/x.md ";
      await expect(prompt(page)).toHaveValue(DRAFT);
      await expect(skillMarks(page)).toHaveText(["/create-plan"]);
      await expect(page.locator("[data-slot=input-group-mirror]")).toHaveText(
        `${DRAFT}\u200B`,
        { useInnerText: false },
      );
      await scanBothThemes(page);

      await pressWithCommand(app, ",");
      await expect(
        page.getByRole("navigation", { name: "Settings" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(NEW_TASK_URL);
      await expect(
        page.getByRole("navigation", { name: "Settings" }),
      ).toHaveCount(0);
      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue(DRAFT);
      await expect(skillMarks(page)).toHaveText(["/create-plan"]);

      await page.reload();
      await expect(newTaskLink(page)).toBeVisible();
      await openNewTask(app, page);
      await expect(prompt(page)).toHaveValue(DRAFT);
      await expect(skillMarks(page)).toHaveText(["/create-plan"]);
    },
    { env: fakeClaude() },
  );
});

test("the Skills list opens under the line of the / it was typed on", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  writeSkills(join(repo, ".claude", "skills"), { tdd: "Red, then green.\n" });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addPlatform(app, page, repo);
      await prompt(page).focus();
      const token = page.locator("[data-slot=prompt-field-token]");

      await page.keyboard.type("/");
      await expect(skillList(page)).toBeVisible();
      const field = await boxOf(prompt(page));
      const firstWord = await boxOf(token);
      const firstLine = await boxOf(skillList(page));
      expect(firstLine.y - field.y).toBeCloseTo(38, 0);
      const gap = firstLine.y - (firstWord.y + firstWord.height);
      await page.keyboard.press("Backspace");
      await expect(skillList(page)).toHaveCount(0);

      await page.keyboard.type("First line");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("Second line");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("Then /t");

      await expect(skillList(page)).toBeVisible();
      const word = await boxOf(token);
      const thirdLine = await boxOf(skillList(page));
      expect(word.y).toBeGreaterThan(firstWord.y + 30);
      expect(thirdLine.y - (word.y + word.height)).toBeCloseTo(gap, 0);
      expect(thirdLine.x).toBeCloseTo(firstLine.x, 0);

      await page.keyboard.type("dd");
      await expect(skillList(page)).toBeVisible();
      await expect(token.locator("[data-skill]")).toHaveText("/tdd");
    },
    { env: fakeClaude() },
  );
});

test("the text behind the prompt has the prompt's metrics and breaks its lines at the same places", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await prompt(page).fill(
        `${"A long sentence that wraps on its own, ".repeat(30)}/tdd ${"x".repeat(300)}`,
      );

      const measured = await page
        .locator("[data-slot=prompt-field]")
        .evaluate((root) => {
          const field = root.querySelector("textarea");
          const mirror = root.querySelector<HTMLElement>(
            "[data-slot=input-group-mirror]",
          );
          if (field === null || mirror === null) {
            throw new Error("expected the prompt and the text behind it");
          }
          const metrics = [field, mirror].map((element) => {
            const style = getComputedStyle(element);
            return {
              fontFamily: style.fontFamily,
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
              letterSpacing: style.letterSpacing,
              padding: style.padding,
              borderWidth: style.borderWidth,
              whiteSpace: style.whiteSpace,
              overflowWrap: style.overflowWrap,
            };
          });
          mirror.style.bottom = "auto";
          const lines = {
            field: field.scrollHeight,
            mirror: mirror.offsetHeight,
            width: { field: field.clientWidth, mirror: mirror.clientWidth },
          };
          mirror.style.bottom = "";
          return { metrics, lines };
        });

      expect(measured.metrics[1]).toEqual(measured.metrics[0]);
      expect(measured.metrics[0]?.fontSize).toBe("14px");
      expect(measured.lines.width.mirror).toBe(measured.lines.width.field);
      expect(measured.lines.field).toBeGreaterThan(200);
      expect(measured.lines.mirror).toBe(measured.lines.field);
      await expect(prompt(page)).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    },
    { env: fakeClaude() },
  );
});

test("a file dropped on the prompt adds its absolute path to the draft, with no copy, and one dropped anywhere else changes nothing", async () => {
  const incident = outsideAnyRepo("incident 0811.md");
  const notes = outsideAnyRepo("notes.md");
  writeFileSync(incident, "# Incident\n");
  writeFileSync(notes, "# Notes\n");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      const url = page.url();
      const hint = page.locator("[data-slot=prompt-field-drop-hint]");

      const dragged = await dragFileOver(page, prompt(page), incident);
      await expect(hint).toBeVisible();
      await expect(hint).toContainText("Drop to insert its path");
      await expect(hint).toContainText(
        "The file is not copied: the agent reads it where it is.",
      );
      await scanBothThemes(page);
      await dragged.drop();

      await expect(prompt(page)).toHaveValue(`"${incident}" `);
      await expect(hint).toHaveCount(0);
      await expect(prompt(page)).toBeFocused();
      await expect(skillList(page)).toHaveCount(0);
      expect(page.url()).toBe(url);

      await (await dragFileOver(page, prompt(page), notes)).drop();
      await expect(prompt(page)).toHaveValue(`"${incident}" ${notes} `);

      await (await dragFileOver(page, heading(page), notes)).drop();
      await expect(heading(page)).toBeVisible();
      await expect(prompt(page)).toHaveValue(`"${incident}" ${notes} `);
      expect(page.url()).toBe(url);
    },
    { env: fakeClaude() },
  );
});
