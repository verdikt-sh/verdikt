import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { installFakeOpen } from "./fake-open.js";
import { createGitRepo, git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  expectFolds,
  flowOption,
  heading,
  menuButton,
  openNewTask,
  pressNewTask,
} from "./new-task-screen.js";
import {
  ORGANIZATION,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { createPassword, followLink, openApp } from "./server-screen.js";

const SHIP = `description: Research then implement
steps:
  - skill: research
    then: goes-on
  - skill: implement
`;

const FIX = `version: 2
description: Fix an issue
inputs:
  goal: { type: prompt, required: true }
  issue: { type: [url, text] }
  base: { type: branch, default: main }
steps:
  - skill: implement
`;

const PLUGIN_REPOSITORY = "northwind/agent-skills";

const OWNER = { email: "marie@northwind.dev", password: "owner-password-1" };

const RELEASE = `description: Review then ship
steps:
  - skill: northwind:review
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWithShipFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  for (const skill of ["research", "implement", "review"]) {
    const folder = join(platform.root, ".claude", "skills", skill);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), `Do the ${skill}.\n`);
  }
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "ship.yaml"), SHIP);
  writeFileSync(join(flows, "fix.yaml"), FIX);
  return platform;
}

function pluginOrigin(): ScriptRepo & { origin: string } {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-plugin-")));
  const origin = join(top, "origin");
  const plugin = createGitRepo(join(origin, PLUGIN_REPOSITORY), {
    commit: false,
  });
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(
    join(plugin, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "northwind" }),
  );
  mkdirSync(join(plugin, "skills", "review"), { recursive: true });
  writeFileSync(join(plugin, "skills", "review", "SKILL.md"), "Review it.\n");
  mkdirSync(join(plugin, "flows"));
  writeFileSync(join(plugin, "flows", "release.yaml"), RELEASE);
  git(plugin, "add", "--all");
  git(
    plugin,
    "-c",
    "user.name=Verdikt Test",
    "-c",
    "user.email=test@verdikt.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "publish",
  );
  return {
    root: plugin,
    origin: `file://${origin}`,
    remove: () => {
      rmSync(top, { recursive: true, force: true });
    },
  };
}

function openFlows(page: Page): Promise<void> {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
}

function lastArgumentOf(call: string[] | undefined): string {
  const path = call?.at(-1);
  return path === undefined ? "" : realpathSync(path);
}

test("the Flows tab lists the flows of each repo with the inputs they ask, shows one read-only, and opens its file in the default editor", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      await openFlows(page);
      const group = page.getByRole("region", { name: /^platform/u });
      await expect(group).toContainText(".verdikt/flows/");
      const ship = group.getByRole("link", { name: /^\/ship/u });
      await expect(ship).toContainText("research");
      await expect(group.getByRole("link", { name: /^\/fix/u })).toContainText(
        "3 inputs",
      );
      await expectNoAccessibilityViolations(page, { electron: true });

      await group.getByRole("link", { name: /^\/fix/u }).click();
      const inputs = page.getByRole("list", { name: "Inputs" });
      await expect(inputs.getByRole("listitem")).toHaveText([
        "goalLong textRequired",
        "issueLink or textOptional",
        "baseBranchDefault main",
      ]);
      await expect(page.getByRole("list", { name: "Steps" })).toContainText(
        "Session",
      );
      await expectNoAccessibilityViolations(page, { electron: true });

      await openFlows(page);
      await ship.hover();
      await expect(group.getByRole("link", { name: "New task" })).toHaveCount(
        0,
      );
      await ship.click();
      await expect(
        page.getByRole("heading", { level: 1, name: "/ship" }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Flows" }),
      ).toHaveAttribute("aria-current", "page");
      await expect(page.getByText("Goes on by itself")).toBeVisible();
      await expect(page.getByRole("textbox")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Edit with Claude" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Edit on GitHub" }),
      ).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });

      await page.getByRole("button", { name: /^Open in /u }).click();
      await expect.poll(() => fake.calls().length).toBe(1);
      expect(lastArgumentOf(fake.calls()[0])).toBe(
        realpathSync(join(platform.root, ".verdikt", "flows", "ship.yaml")),
      );
    },
    { env: fake.env },
  );
});

test("New flow opens an empty file of the project in the default editor, and the Flows tab marks it New until it is deleted", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  commitAll(platform.root, "add the flows");
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);

      await openFlows(page);
      await page.getByRole("link", { name: "New flow" }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "New flow" }),
      ).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });

      await page.getByRole("textbox", { name: "Name" }).fill("release-notes");
      await page
        .getByRole("button", { name: /^Open an empty file in /u })
        .click();
      await expect.poll(() => fake.calls().length).toBe(1);
      const file = join(
        platform.root,
        ".verdikt",
        "flows",
        "release-notes.yaml",
      );
      expect(lastArgumentOf(fake.calls()[0])).toBe(realpathSync(file));
      await expect(
        page.getByRole("heading", { level: 1, name: "/release-notes" }),
      ).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });

      await openFlows(page);
      const group = page.getByRole("region", { name: /^platform/u });
      const row = group
        .getByRole("listitem")
        .filter({ has: page.getByRole("link", { name: /^\/release-notes/u }) });
      await expect(row.getByText("New", { exact: true })).toBeVisible();

      await page.goBack();
      const more = page.getByRole("button", { name: "More actions" });
      await expect(more).toBeVisible();
      const script = join(platform.root, "scripts", "notes.sh");
      mkdirSync(join(platform.root, "scripts"), { recursive: true });
      writeFileSync(script, "echo notes\n");
      writeFileSync(file, "steps:\n  - run: ./scripts/notes.sh\n");
      const dialog = page.getByRole("dialog", {
        name: "Delete /release-notes?",
      });
      await expect(async () => {
        await more.click();
        await page.getByRole("menuitem", { name: "Delete" }).click();
        await expect(dialog).toBeVisible();
        const files = await dialog.getByRole("listitem").allTextContents();
        if (files.length !== 2) {
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
        }
        expect(files).toHaveLength(2);
      }).toPass({ timeout: 30_000 });
      await dialog.getByRole("button", { name: /^Delete/u }).click();
      await expect(group.getByRole("link", { name: /^\/ship/u })).toBeVisible();
      await expect(
        group.getByRole("link", { name: /^\/release-notes/u }),
      ).toHaveCount(0);
      expect(existsSync(file)).toBe(false);
      expect(existsSync(script)).toBe(false);
    },
    { env: fake.env },
  );
});

test("Edit with Claude shows the graph of what the working tree changed in a flow against its base ref, and the change of a step once it is clicked", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  git(platform.root, "add", "--all");
  git(
    platform.root,
    "-c",
    "user.name=Verdikt Test",
    "-c",
    "user.email=test@verdikt.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "flows",
  );
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(
    platform.root,
    "symbolic-ref",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/main",
  );
  writeFileSync(
    join(platform.root, ".verdikt", "flows", "ship.yaml"),
    `${SHIP}  - skill: review\n`,
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await openFlows(page);
    await page.getByRole("link", { name: /^\/ship/u }).click();
    const local = page.getByRole("region", { name: "Local changes" });
    await expect(local.getByLabel("What changed")).toContainText(
      "1 step added",
    );

    await page.getByRole("link", { name: "Edit with Claude" }).click();
    const edit = page.getByRole("main", { name: "Edit with Claude" });
    await expect(edit.getByLabel("What changed")).toContainText("1 step added");
    await expect(edit.getByRole("textbox")).toHaveAccessibleName(
      "What should change in /ship?",
    );
    await expectNoAccessibilityViolations(page, { electron: true });

    await edit.locator('[data-step="review"]').click();
    await expect(
      edit.getByRole("region", { name: "Change of /review" }),
    ).toContainText("Added");
    await expectNoAccessibilityViolations(page, { electron: true });

    await edit.getByRole("link", { name: "Open the flow" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "/ship" }),
    ).toBeVisible();
  });
});

test("Test on a script step not yet approved asks to approve it on the spot, runs it once approved, and leaves no worktree behind", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  mkdirSync(join(platform.root, "scripts"));
  writeFileSync(
    join(flows, "check.yaml"),
    "description: Check the repo\nsteps:\n  - run: ./scripts/check.sh\n",
  );
  writeFileSync(
    join(platform.root, "scripts", "check.sh"),
    [
      "#!/bin/sh",
      "echo checked",
      '"$VERDIKT_COMMAND" output short=done',
      `"$VERDIKT_COMMAND" output long="${"The release notes are ready. ".repeat(60)}"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await openFlows(page);
    await page.getByRole("link", { name: /^\/check/u }).click();
    await page.getByRole("button", { name: "Test check" }).click();

    const card = page.getByRole("region", { name: "Test check" });
    const says = await card.getByText("Runs the script for real").boundingBox();
    const run = card.getByRole("button", { name: "Run test" });
    const button = await run.boundingBox();
    expect(button?.x).toBeGreaterThan((says?.x ?? 0) + (says?.width ?? 0));
    expect(button?.y).toBeLessThan((says?.y ?? 0) + (says?.height ?? 0));
    await run.click();
    const review = page.getByRole("dialog", { name: "Run this script?" });
    await expect(review).toContainText("echo checked");
    await page.keyboard.press("Escape");
    await expect(card).toContainText("Needs you");
    await expect(card).toContainText("./scripts/check.sh is not approved yet");
    await expect(
      card.getByRole("button", { name: "Review and run" }),
    ).toBeFocused();
    await expectNoAccessibilityViolations(page, { electron: true });
    await page.keyboard.press("Enter");
    await expect(review).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(card).toContainText("Passed");
    await expect(card.getByRole("button", { name: "Run again" })).toBeVisible();
    const sent = card.getByLabel("What was sent").getByRole("listitem");
    const long = sent.filter({ hasText: "release notes" });
    await expect(sent.filter({ hasText: "done" })).toBeVisible();
    await expectFolds(long, long.getByRole("paragraph"));
    await expect(card.getByRole("button", { name: "Show more" })).toHaveCount(
      1,
    );
    await expect
      .poll(() => git(platform.root, "worktree", "list").split("\n").length)
      .toBe(1);
    await expectNoAccessibilityViolations(page, { electron: true });

    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: "/check" }),
    ).toBeVisible();
  });
});

test("a repo whose main branch is trunk says it was not found, in Flows and in New task, until the remote names it", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  const { root } = platform;
  commitAll(root, "add the flows");
  git(root, "branch", "--move", "trunk");
  git(join(root, ".."), "init", "--quiet", "--bare", "remote.git");
  git(root, "remote", "add", "origin", join(root, "..", "remote.git"));
  git(root, "push", "--quiet", "origin", "trunk");
  const missing = "The main branch of the remote was not found";
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, root);

    await openFlows(page);
    const group = page.getByRole("region", { name: /^platform/u });
    await expect(group.getByRole("note")).toContainText(missing);
    await expect(group.getByRole("note")).toContainText(
      "git remote set-head origin <branch>",
    );
    await expect(group.getByRole("link", { name: /^\/ship/u })).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await pressNewTask(app);
    const note = page.getByRole("region", { name: "Flows" }).getByRole("note");
    await expect(note).toContainText(missing);
    await expect(flowOption(page, "/ship")).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });
    await menuButton(page, "Flows from").click();
    await page.getByRole("menuitem", { name: /^Start from/u }).click();
    await page.getByRole("option", { name: "origin/trunk" }).click();
    await expect(note).toHaveCount(0);
    await expect(flowOption(page, "/ship")).toBeVisible();

    await openFlows(page);
    await expect(group.getByRole("note")).toBeVisible();
    git(root, "remote", "set-head", "origin", "trunk");
    await expect(group.getByRole("note")).toHaveCount(0);
    await expect(group.getByRole("link", { name: /^\/ship/u })).toBeVisible();
  });
});

test("New flow asks what to start from only where there is a flow to copy", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await openFlows(page);
    await page.getByRole("link", { name: "Write the first one" }).click();
    const form = page.getByRole("main", { name: "New flow" });
    await expect(form.getByRole("textbox", { name: "Name" })).toBeVisible();
    await expect(form.getByText("Start from")).toHaveCount(0);
    await expect(form.getByRole("button", { name: "Empty" })).toHaveCount(0);

    const flows = join(platform.root, ".verdikt", "flows");
    mkdirSync(flows, { recursive: true });
    writeFileSync(join(flows, "ship.yaml"), SHIP);
    await form.getByRole("button", { name: "Copy of a flow" }).click();
    await form.getByRole("combobox", { name: "Flow to copy" }).click();
    await page.getByRole("option", { name: "/ship" }).click();
    await expect(form.getByText("Start from")).toBeVisible();
  });
});

test("a personal flow and a flow of a repo cloned from GitHub both open in the default editor", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  git(
    platform.root,
    "remote",
    "add",
    "origin",
    "git@github.com:northwind/platform.git",
  );
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      const personal = join(await homeOf(app), ".verdikt", "flows");
      mkdirSync(personal, { recursive: true });
      writeFileSync(join(personal, "tidy.yaml"), "steps:\n  - skill: review\n");

      await openFlows(page);
      await page
        .getByRole("region", { name: /^Personal/u })
        .getByRole("link", { name: /\/tidy/u })
        .click();
      await expect(
        page.getByText("Personal · ~/.verdikt/flows/tidy.yaml"),
      ).toBeVisible();
      await page.getByRole("button", { name: /^Open in /u }).click();
      await expect.poll(() => fake.calls().length).toBe(1);
      expect(lastArgumentOf(fake.calls()[0])).toBe(
        realpathSync(join(personal, "tidy.yaml")),
      );

      await openFlows(page);
      await page
        .getByRole("region", { name: /^platform/u })
        .getByRole("link", { name: /\/ship/u })
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: "/ship" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Edit on GitHub" }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: /^Open in /u }).click();
      await expect.poll(() => fake.calls().length).toBe(2);
      expect(lastArgumentOf(fake.calls()[1])).toBe(
        realpathSync(join(platform.root, ".verdikt", "flows", "ship.yaml")),
      );
    },
    { env: fake.env },
  );
});

test("the open Flows tab shows a flow written by hand into a repo added while the app runs, and into a personal flows folder made after it opened", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const home = await homeOf(app);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    const group = page.getByRole("region", { name: /^platform/u });
    await expect(group.getByRole("link", { name: /^\/ship/u })).toBeVisible();

    writeFileSync(
      join(platform.root, ".verdikt", "flows", "hotfix.yaml"),
      "steps:\n  - skill: implement\n",
    );
    await expect(group.getByRole("link", { name: /\/hotfix/u })).toBeVisible();

    const personal = join(home, ".verdikt", "flows");
    mkdirSync(personal, { recursive: true });
    writeFileSync(join(personal, "tidy.yaml"), "steps:\n  - skill: review\n");
    await expect(
      page
        .getByRole("region", { name: /^Personal/u })
        .getByRole("link", { name: /^\/tidy/u }),
    ).toBeVisible();
  });
});

test.describe("with a server that publishes an organisation plugin", () => {
  useRealPostgres();

  test("the organisation's flows come first, read-only, and open in the default editor", async () => {
    const plugin = pluginOrigin();
    scratch.push(plugin);
    const fake = installFakeOpen(test.info().outputPath("fake-open"));
    await withRealServer(
      async (server) => {
        const appLink = await server.appLinkOf(await server.firstAdminLink());
        await withApp(
          test.info().outputPath("user-data"),
          async (app) => {
            const page = await openApp(app, "light");
            expect(await followLink(app, appLink)).toBe(true);
            await createPassword(page, OWNER);
            await expect(heading(page)).toBeVisible();

            await page
              .getByRole("navigation", { name: "Main" })
              .getByRole("link", { name: "Flows" })
              .click();
            const group = page.getByRole("region", {
              name: new RegExp(`^${ORGANIZATION}`, "u"),
            });
            await expect(group).toContainText(PLUGIN_REPOSITORY);
            const release = group.getByRole("link", {
              name: /^\/northwind:release/u,
            });
            await expect(release).toBeVisible();
            await expectNoAccessibilityViolations(page, { electron: true });

            await release.click();
            await expect(
              page.getByRole("heading", {
                level: 1,
                name: "/northwind:release",
              }),
            ).toBeVisible();
            await expect(
              page.getByText(`${PLUGIN_REPOSITORY} · flows/release.yaml`),
            ).toBeVisible();
            await expect(
              page.getByRole("button", { name: "Edit on GitHub" }),
            ).toHaveCount(0);
            await expectNoAccessibilityViolations(page, { electron: true });

            await page.getByRole("button", { name: /^Open in /u }).click();
            await expect.poll(() => fake.calls().length).toBe(1);
            expect(lastArgumentOf(fake.calls()[0])).toMatch(
              /\/flows\/release\.yaml$/u,
            );
          },
          {
            env: {
              ...fake.env,
              VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: plugin.origin,
            },
          },
        );
      },
      { env: { VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: PLUGIN_REPOSITORY } },
    );
  });
});
