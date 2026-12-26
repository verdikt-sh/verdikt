import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { fakeClaude } from "./fake-claude.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pressNewTask,
  prompt,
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

const REVIEWED = `description: Review the change
steps:
  - skill: review
`;

const REVIEW_FILE = ".claude/skills/review/SKILL.md";

function reviewSkill(told: string): string {
  return `---\ndescription: Reviews the change\n---\n${told}\n`;
}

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

function repoWithAnEditedSkill(): ScriptRepo {
  const platform = repoWithoutLaunch();
  put(platform.root, ".verdikt/flows/reviewed.yaml", REVIEWED);
  put(platform.root, REVIEW_FILE, reviewSkill("Review once."));
  commitAll(platform.root, "add the reviewed flow");
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  put(platform.root, REVIEW_FILE, reviewSkill("Review twice."));
  return platform;
}

function runFrom(page: Page): Locator {
  return page.getByRole("group", { name: "Run from" });
}

function flowStrip(page: Page): Locator {
  return page.getByRole("region", { name: "Flow" });
}

async function skillVersionOf(page: Page): Promise<string> {
  const version = flowStrip(page).getByTitle(
    "This step runs the project skill /review as it was when the run started.",
  );
  await expect(version).toHaveText(/^skill [0-9a-f]{7}$/u);
  return version.innerText();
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

    const again = page.getByRole("menuitem", {
      name: /^Run again with the modified flow/u,
    });
    await page.getByRole("button", { name: "Flow actions" }).click();
    await expect(again).toContainText(
      "The flow has not changed since this run",
    );
    await expect(again).toBeDisabled();
    await page.keyboard.press("Escape");

    put(platform.root, ".verdikt/flows/greet.yaml", GREET_THEN_WAVE);
    put(platform.root, "scripts/wave.sh", "#!/bin/sh\necho waved\n");
    await page.getByRole("button", { name: "Flow actions" }).click();
    await again.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("New version read from your local copy");
    await expect(runFrom(page)).toHaveCount(0);
    await expect(
      dialog.getByRole("listitem").filter({ hasText: "wave" }),
    ).toContainText("runs again");
    await scanBothThemes(page);
    await dialog.getByRole("button", { name: "Start run 2" }).click();
    await page.getByRole("button", { name: "Trust and start" }).click();

    await expect(stepArea(page)).toContainText("waved");
  });
});

test("a flow whose skill alone was edited says so, and runs the version picked, from New task as in a task that exists", async () => {
  const platform = repoWithAnEditedSkill();
  scratch.push(platform);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Flows" })
        .click();

      await expect(flowRow(page, "/reviewed")).toContainText("local changes");
      await pressNewTask(app);
      await page.getByRole("option", { name: /^\/reviewed/u }).click();
      await page.keyboard.press("Enter");
      await runFrom(page)
        .getByRole("button", { name: /1 file differs/u })
        .click();
      await expect(page.getByRole("status")).toContainText(REVIEW_FILE);
      await page
        .getByRole("textbox", { name: /What should it work on/u })
        .fill("the logout");
      await scanBothThemes(page);
      await page
        .getByRole("button", { name: /^Launch from your local copy/u })
        .click();
      await expect(flowStrip(page)).toContainText("working tree");
      const edited = await skillVersionOf(page);

      await page.getByRole("link", { name: "New standalone session" }).click();
      await prompt(page).fill("/reviewed again");
      await expect(
        runFrom(page).getByRole("button", { name: /^origin\/main/u }),
      ).toHaveAttribute("aria-current", "page");
      await scanBothThemes(page);
      await page.getByRole("button", { name: /^Launch/u }).click();
      await expect(flowStrip(page)).toContainText("origin/main");
      expect(await skillVersionOf(page)).not.toBe(edited);
    },
    { env: fakeClaude() },
  );
});

test("a flow typed in the prompt of New task says the version it runs, and runs the one picked", async () => {
  const platform = repoWithAnEditedSkill();
  scratch.push(platform);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await expect(runFrom(page)).toHaveCount(0);

      await prompt(page).fill("/reviewed the logout");

      await expect(
        runFrom(page).getByRole("button", { name: /^origin\/main/u }),
      ).toHaveAttribute("aria-current", "page");
      await runFrom(page)
        .getByRole("button", { name: /1 file differs/u })
        .click();
      await expect(page.getByRole("status")).toContainText(REVIEW_FILE);
      await scanBothThemes(page);
      await page.getByRole("button", { name: /^Launch/u }).click();
      await expect(flowStrip(page)).toContainText("working tree");
    },
    { env: fakeClaude() },
  );
});

const SIZES = [
  { width: 1280, height: 800 },
  { width: 800, height: 600 },
];

async function isWhole(item: Locator): Promise<boolean> {
  return item.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const seen = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    const holder = node.parentElement?.getBoundingClientRect();
    return (
      node.contains(seen) &&
      holder !== undefined &&
      box.left >= holder.left &&
      box.right <= holder.right
    );
  });
}

test("every changed file of a flow is reached by mouse and by keyboard, and Discard touches the files its dialog lists", async () => {
  const platform = repoWithAnEditedSkill();
  scratch.push(platform);
  const names = Array.from(
    { length: 12 },
    (_, at) => `.claude/skills/review/references/notes-${String(at + 10)}.md`,
  );
  for (const name of names) put(platform.root, name, "Notes.\n");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    await page.getByRole("link", { name: "/reviewed" }).click();
    const card = page.getByRole("region", { name: "Local changes" });
    const files = card.getByRole("group", { name: "Files" });
    const tabs = files.getByRole("button");
    await expect(tabs).toHaveCount(names.length + 1);

    for (const size of SIZES) {
      await app.evaluate(({ BrowserWindow }, { width, height }) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
      }, size);
      await files.hover();
      await page.mouse.wheel(0, 2000);
      await expect.poll(() => isWhole(tabs.last())).toBe(true);
      await tabs.first().focus();
      for (let at = 0; at < names.length; at += 1) {
        await page.keyboard.press("Tab");
        await expect(tabs.nth(at + 1)).toBeFocused();
        await expect.poll(() => isWhole(tabs.nth(at + 1))).toBe(true);
      }
    }

    await card.getByRole("button", { name: "Discard local changes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("listitem")).toHaveCount(names.length + 1);
    await scanBothThemes(page);
    const late = ".claude/skills/review/late.md";
    put(platform.root, late, "Late.\n");
    const list = await dialog
      .getByRole("region", { name: "Files Discard touches" })
      .boundingBox();
    const footer = await dialog
      .locator('[data-slot="dialog-footer"]')
      .boundingBox();
    expect(footer?.y).toBeGreaterThan((list?.y ?? 0) + (list?.height ?? 0) + 8);
    await dialog.getByRole("button", { name: /^Discard/u }).click();

    await expect(tabs).toHaveCount(1);
    await expect(tabs).toContainText("late.md");
    expect(readFileSync(join(platform.root, REVIEW_FILE), "utf8")).toBe(
      reviewSkill("Review once."),
    );
    expect(
      names.filter((name) => existsSync(join(platform.root, name))),
    ).toEqual([]);

    rmSync(join(platform.root, ".claude/skills/review"), { recursive: true });
    await expect(tabs).toContainText("SKILL.mddeleted");
  });
});
