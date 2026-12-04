import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { createGitRepo, git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, heading, openNewTask } from "./new-task-screen.js";
import {
  ORGANIZATION,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { createPassword, followLink, openApp } from "./server-screen.js";
import { openedExternally, stubOpenExternal } from "./terminal-links.js";

const SHIP = `# how we ship
description: Research then implement
steps:
  - skill: research
    then: goes-on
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

test("the Flows tab lists the flows of each repo, and edits one in place, keeping the comments of its file", async () => {
  const platform = repoWithShipFlow();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    const group = page.getByRole("region", { name: /^platform/u });
    await expect(group).toContainText(".verdikt/flows/");
    await expect(group.getByRole("link")).toContainText("/ship");
    await expect(group.getByRole("link")).toContainText("research");
    await expectNoAccessibilityViolations(page, { electron: true });

    await group.getByRole("link").click();
    await expect(
      page.getByRole("heading", { level: 1, name: "/ship" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Flows" }),
    ).toHaveAttribute("aria-current", "page");
    await page
      .getByRole("button", { name: "After this step: Goes on by itself" })
      .click();
    await page.getByRole("menuitemradio", { name: /^Waits for you/u }).click();
    await page.getByRole("button", { name: "Skills: Add step" }).click();
    await page.getByRole("menuitemradio", { name: /^\/review/u }).click();
    await expect(
      page.getByRole("button", { name: /^Step 3 settings/u }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    const text = readFileSync(
      join(platform.root, ".verdikt", "flows", "ship.yaml"),
      "utf8",
    );
    expect(text).toContain("# how we ship");
    expect(text).not.toContain("then: goes-on");
    expect(text).toContain("- skill: review");
  });
});

test("New flow writes a personal new-flow and opens it; renaming its title renames its file", async () => {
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
    await page.getByRole("button", { name: "New flow" }).click();
    await page.getByRole("button", { name: "/new-flow" }).click();
    const name = page.getByRole("textbox", { name: "Flow name" });
    await expect(name).toHaveValue("/new-flow");
    await expect(
      page.getByText("Personal · ~/.verdikt/flows/new-flow.yaml"),
    ).toBeVisible();

    await name.fill("review-loop");
    await name.press("Enter");
    await expect(
      page.getByText("Personal · ~/.verdikt/flows/review-loop.yaml"),
    ).toBeVisible();
    expect(
      readFileSync(join(home, ".verdikt", "flows", "review-loop.yaml"), "utf8"),
    ).toBe("steps:\n");

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Flows" })
      .click();
    await expect(
      page.getByRole("region", { name: /^Personal/u }).getByRole("link"),
    ).toContainText("/review-loop");
  });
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
    await expect(group.getByRole("link")).toContainText("/ship");

    writeFileSync(
      join(platform.root, ".verdikt", "flows", "hotfix.yaml"),
      "steps:\n  - skill: implement\n",
    );
    await expect(group.getByRole("link", { name: /\/hotfix/u })).toBeVisible();

    const personal = join(home, ".verdikt", "flows");
    mkdirSync(personal, { recursive: true });
    writeFileSync(join(personal, "tidy.yaml"), "steps:\n  - skill: review\n");
    await expect(
      page.getByRole("region", { name: /^Personal/u }).getByRole("link"),
    ).toContainText("/tidy");
  });
});

test.describe("with a server that publishes an organisation plugin", () => {
  useRealPostgres();

  test("the organisation's flows come first, read-only, and open on GitHub to be edited", async () => {
    const plugin = pluginOrigin();
    scratch.push(plugin);
    await withRealServer(
      async (server) => {
        const appLink = await server.appLinkOf(await server.firstAdminLink());
        await withApp(
          test.info().outputPath("user-data"),
          async (app) => {
            const page = await openApp(app, "light");
            await stubOpenExternal(app);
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
            await expect(group.getByRole("link")).toContainText(
              "/northwind:release",
            );
            await expectNoAccessibilityViolations(page, { electron: true });

            await group.getByRole("link").click();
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
              page.getByRole("button", { name: "Skills: Add step" }),
            ).toHaveCount(0);
            await expectNoAccessibilityViolations(page, { electron: true });

            await page.getByRole("button", { name: "Edit on GitHub" }).click();
            await expect
              .poll(() => openedExternally(app))
              .toEqual([
                `https://github.com/${PLUGIN_REPOSITORY}/blob/HEAD/flows/release.yaml`,
              ]);
          },
          { env: { VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: plugin.origin } },
        );
      },
      { env: { VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: PLUGIN_REPOSITORY } },
    );
  });
});
