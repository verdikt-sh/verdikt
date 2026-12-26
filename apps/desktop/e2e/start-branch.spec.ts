import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  chooseFlowsFrom,
  continueWithoutFlow,
  fakeClaude,
  flowOption,
  menuButton,
  openNewTask,
  pressNewTask,
  prompt,
  scanBothThemes,
  submitTask,
} from "./new-task-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { nextClaudeStart } from "./session-screen.js";

const scratch: ScriptRepo[] = [];
const servers: Server[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const server of servers.splice(0)) server.close();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function commitFlow(root: string, name: string, says: string): void {
  put(
    root,
    `.verdikt/flows/${name}.yaml`,
    `description: Says ${says}\nsteps:\n  - run: ./scripts/say.sh\n    id: say\n`,
  );
  put(root, "scripts/say.sh", `#!/bin/sh\necho "says ${says}"\n`);
  commitAll(root, `say ${says}`);
}

function repoWithBranches(): ScriptRepo {
  const made = repoWithoutLaunch();
  const { root } = made;
  scratch.push(made);
  const remote = join(root, "..", "remote.git");
  git(join(root, ".."), "init", "--quiet", "--bare", "remote.git");
  git(root, "remote", "add", "origin", remote);
  commitFlow(root, "ship", "main");
  git(root, "push", "--quiet", "origin", "main");
  put(
    root,
    ".verdikt/flows/deeper.yaml",
    "description: Only on asks\ninputs:\n  goal:\n    type: prompt\n    required: true\nsteps:\n  - run: ./scripts/say.sh\n    id: say\n",
  );
  commitAll(root, "ask deeper");
  git(root, "push", "--quiet", "origin", "main:refs/heads/asks");
  git(root, "reset", "--quiet", "--hard", "HEAD~1");
  git(root, "fetch", "--quiet", "origin");
  git(root, "remote", "set-head", "origin", "main");
  git(root, "checkout", "--quiet", "-b", "next", "main");
  git(root, "rm", "--quiet", ".verdikt/flows/ship.yaml");
  commitFlow(root, "next-flow", "next");
  git(root, "push", "--quiet", "origin", "next");
  git(root, "checkout", "--quiet", "-b", "try", "main");
  git(root, "rm", "--quiet", ".verdikt/flows/ship.yaml");
  commitFlow(root, "try-flow", "try");
  git(root, "checkout", "--quiet", "main");
  git(root, "branch", "--quiet", "-D", "next");
  return made;
}

function branchField(page: Page): Locator {
  return page.getByRole("combobox", { name: "Find a branch" });
}

function branchOption(page: Page, name: string): Locator {
  return page
    .getByRole("listbox", { name: "Branches" })
    .getByRole("option", { name: new RegExp(`^${name}`, "u") });
}

async function openBranches(page: Page, menu: string): Promise<void> {
  await menuButton(page, menu).click();
  await page.getByRole("menuitem", { name: /^Start from/u }).click();
  await expect(branchField(page)).toBeFocused();
}

async function openBranchesWithKeys(page: Page): Promise<void> {
  await menuButton(page, "Flows from").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("menuitem", { name: "Add a repository…" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(
    page.getByRole("menuitem", { name: /^Start from/u }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(branchField(page)).toBeFocused();
}

async function chooseBranch(page: Page, name: string): Promise<void> {
  await openBranches(page, "Flows from");
  await branchOption(page, name).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function flowsOf(
  app: ElectronApplication,
  page: Page,
  repo: ScriptRepo,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, repo.root);
  await pressNewTask(app);
  await expect(flowOption(page, "/ship")).toBeVisible();
}

async function launchFlow(page: Page, token: string): Promise<void> {
  await flowOption(page, token).click();
  await page.getByRole("button", { name: /^Launch/u }).click();
  await page.getByRole("button", { name: "Trust and start" }).click();
  await expect(page).toHaveURL(/\/tasks\/[\w-]+\/runs\/[\w-]+\/steps\/0$/u);
}

function newestTaskCommit(root: string): string {
  const [newest = ""] = git(
    root,
    "for-each-ref",
    "--sort=-creatordate",
    "--format=%(objectname)",
    "--exclude=refs/heads/main",
    "--exclude=refs/heads/try",
    "refs/heads",
  ).split("\n");
  return newest;
}

test("a remote branch, then a local one, each gives its own flows, scripts and worktree", async () => {
  const platform = repoWithBranches();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await menuButton(page, "Flows from").click();
    await expect(
      page.getByRole("menuitem", { name: /^Start from/u }),
    ).toContainText("origin/main");
    await page.keyboard.press("Escape");

    await openBranches(page, "Flows from");
    await expect(branchOption(page, "origin/main")).toContainText("Default");
    await expect(branchOption(page, "main")).toContainText("Checked out");
    await scanBothThemes(page);
    await branchOption(page, "origin/next").hover();
    await expect(branchOption(page, "origin/next")).toHaveCSS(
      "background-color",
      /^(?!rgba\(0, 0, 0, 0\)$)/u,
    );
    await branchOption(page, "origin/next").click();

    await expect(flowOption(page, "/next-flow")).toBeVisible();
    await expect(flowOption(page, "/ship")).toHaveCount(0);
    await expect(menuButton(page, "Flows from")).toHaveText(
      "platform origin/next",
    );
    await launchFlow(page, "/next-flow");
    const step = page.getByRole("region", { name: "Step" });
    await expect(step).toContainText("says next");
    await expect(page.getByRole("region", { name: "Flow" })).toContainText(
      "origin/next",
    );
    await expect(page.getByRole("region", { name: "Flow" })).not.toContainText(
      "·",
    );
    expect(newestTaskCommit(platform.root)).toBe(
      git(platform.root, "rev-parse", "refs/remotes/origin/next"),
    );

    await pressNewTask(app);
    await expect(flowOption(page, "/next-flow")).toBeVisible();
    await chooseBranch(page, "try");
    await expect(flowOption(page, "/try-flow")).toBeVisible();
    await expect(flowOption(page, "/next-flow")).toHaveCount(0);
    await launchFlow(page, "/try-flow");
    await expect(step).toContainText("says try");
  });
});

test("the branch is found and chosen with the keyboard alone, and Escape changes nothing", async () => {
  const platform = repoWithBranches();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);

    await openBranchesWithKeys(page);
    await page.keyboard.type("zzz");
    await expect(page.getByText("No branch matches.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(flowOption(page, "/ship")).toBeVisible();

    await openBranchesWithKeys(page);
    await page.keyboard.press("ArrowDown");
    await expect(
      page
        .getByRole("listbox", { name: "Branches" })
        .getByRole("option")
        .nth(1),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.type("next");
    await expect(branchOption(page, "origin/next")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Enter");

    await expect(flowOption(page, "/next-flow")).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Filter flows" }),
    ).toBeFocused();
  });
});

test("a session without a flow starts from the branch, and each repository keeps its own after a restart", async () => {
  const platform = repoWithBranches();
  const other = repoWithBranches();
  const widget = join(other.root, "..", "widget");
  git(join(other.root, ".."), "clone", "--quiet", "remote.git", "widget");
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, widget);
      await addGitRepository(app, page, platform.root);
      await openBranches(page, "Repository");
      await branchOption(page, "try").click();
      await expect(menuButton(page, "Repository")).toHaveText("platform try");
      await submitTask(page, "Fix the login");
      await expect(async () => {
        expect(newestTaskCommit(platform.root)).toBe(
          git(platform.root, "rev-parse", "refs/heads/try"),
        );
      }).toPass();
    },
    { env: fakeClaude() },
  );
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await pressNewTask(app);
      await expect(flowOption(page, "/try-flow")).toBeVisible();
      await expect(menuButton(page, "Flows from")).toHaveText("platform try");
      await chooseFlowsFrom(page, /^widget/u);
      await expect(menuButton(page, "Flows from")).toHaveText("widget");
      await expect(flowOption(page, "/ship")).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("the form of a flow changes its branch in place, and says when the flow is not on it", async () => {
  const platform = repoWithBranches();
  const { root } = platform;
  put(
    root,
    ".verdikt/flows/ask.yaml",
    "description: Asks for a goal\ninputs:\n  goal:\n    type: prompt\n    required: true\nsteps:\n  - run: ./scripts/say.sh\n    id: say\n",
  );
  commitAll(root, "ask for a goal");
  git(root, "push", "--quiet", "origin", "main");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await flowOption(page, "/ask").click();
    await page.keyboard.press("Enter");
    const start = menuButton(page, "Start from");
    await expect(start).toHaveText("platform origin/main");

    await start.click();
    await expect(branchField(page)).toBeFocused();
    await scanBothThemes(page);
    await branchOption(page, "origin/next").click();

    await expect(start).toHaveText("platform origin/next");
    await expect(page.getByRole("alert")).toHaveText(
      "/ask is not on origin/next. Pick another branch, or another flow.",
    );
    await start.click();
    await branchOption(page, "origin/main").click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("form", { name: /\/ask/u })).toBeVisible();

    await pressNewTask(app);
    await chooseBranch(page, "origin/asks");
    await flowOption(page, "/deeper").click();
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name: "Open the flow" }).click();
    const opened = page.getByRole("main", { name: "Flow" });
    await expect(
      opened.getByRole("heading", { name: "/deeper" }),
    ).toBeVisible();
    await expect(opened).toContainText("origin/asks");
    await expect(
      opened.getByRole("link", { name: "Edit with Claude" }),
    ).toHaveCount(0);
  });
});

async function skillGiven(seen: number): Promise<string> {
  const { args } = await nextClaudeStart(seen);
  const given = args
    .filter((_, index) => args[index - 1] === "--plugin-dir")
    .map((folder) => join(folder, "skills", "guide", "SKILL.md"))
    .find((file) => existsSync(file));
  return given === undefined ? "" : readFileSync(given, "utf8");
}

test("a skill step is given the text its skill has on the start branch", async () => {
  const platform = repoWithBranches();
  const { root } = platform;
  const skill = ".claude/skills/guide/SKILL.md";
  put(
    root,
    ".verdikt/flows/guided.yaml",
    "description: Follows the guide\nsteps:\n  - skill: guide\n    args: now\n",
  );
  put(root, skill, "Follow the guide of main.\n");
  commitAll(root, "add the guide");
  git(root, "push", "--quiet", "origin", "main");
  git(root, "checkout", "--quiet", "-b", "guides");
  put(root, skill, "Follow the guide of guides.\n");
  commitAll(root, "change the guide");
  git(root, "push", "--quiet", "origin", "guides");
  git(root, "checkout", "--quiet", "main");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await flowsOf(app, page, platform);
      for (const [seen, name, text] of [
        [0, "origin/guides", "Follow the guide of guides."],
        [1, "origin/main", "Follow the guide of main."],
      ] as const) {
        await chooseBranch(page, name);
        await flowOption(page, "/guided").click();
        await page.getByRole("button", { name: /^Launch/u }).click();
        expect(await skillGiven(seen)).toContain(text);
        await pressNewTask(app);
      }
    },
    { env: fakeClaude() },
  );
});

test("the branch takes the room left beside New flow, and a long repository name stays readable in a narrow window", async () => {
  const platform = repoWithBranches();
  const long = "a-repository-with-a-name-far-too-long-for-the-button";
  const parent = join(platform.root, "..");
  git(parent, "clone", "--quiet", "remote.git", long);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await chooseBranch(page, "origin/next");
    const button = menuButton(page, "Flows from");
    const cut = (text: string): Promise<boolean> =>
      button
        .getByText(text)
        .evaluate(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth);
    expect(await cut("platform")).toBe(false);
    expect(await cut("origin/next")).toBe(false);

    await flowsOf(app, page, { ...platform, root: join(parent, long) });
    await chooseBranch(page, "origin/next");
    await page.setViewportSize({ width: 800, height: 600 });
    await expect(button).toHaveAccessibleName(
      `Flows from: ${long} origin/next`,
    );
    const name = await button.getByText(long).boundingBox();
    const whole = await button.boundingBox();
    expect(name?.width).toBeGreaterThan((whole?.width ?? Infinity) / 2);
  });
});

test("a start branch deleted since is named, starts nothing, and another can be picked", async () => {
  const platform = repoWithBranches();
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await chooseBranch(page, "try");
    await expect(flowOption(page, "/try-flow")).toBeVisible();
  });
  git(platform.root, "branch", "--quiet", "-D", "try");
  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await pressNewTask(app);
    await expect(page.getByRole("alert")).toHaveText(
      "try no longer exists. Pick another branch under Start from.",
    );
    await expect(flowOption(page, "/")).toHaveCount(0);
    await scanBothThemes(page);
    await flowOption(page, "No flow").click();
    await continueWithoutFlow(page).click();
    await prompt(page).fill("Fix the login");
    await expect(page.getByRole("button", { name: /^Launch/u })).toBeDisabled();

    await openBranches(page, "Repository");
    await branchOption(page, "origin/main").click();

    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Launch/u })).toBeEnabled();
  });
});

test("the branches open at once while the remote answers nothing", async () => {
  const platform = repoWithBranches();
  const silent = createServer(() => undefined);
  servers.push(silent);
  await new Promise<void>((resolve) => {
    silent.listen(0, "127.0.0.1", resolve);
  });
  const address = silent.address();
  const port = typeof address === "object" ? (address?.port ?? 0) : 0;
  git(
    platform.root,
    "remote",
    "set-url",
    "origin",
    `git://127.0.0.1:${String(port)}/platform.git`,
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await openBranches(page, "Flows from");
    await expect(branchOption(page, "origin/next")).toBeVisible();
    await branchOption(page, "origin/next").click();
    await expect(flowOption(page, "/next-flow")).toBeVisible();
  });
});

test("a flow nobody committed is offered at the base ref and the checked out one, not at another", async () => {
  const platform = repoWithBranches();
  put(
    platform.root,
    ".verdikt/flows/draft.yaml",
    "description: Not committed\nsteps:\n  - run: ./scripts/say.sh\n    id: say\n",
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await flowsOf(app, page, platform);
    await expect(flowOption(page, "/draft")).toBeVisible();

    await chooseBranch(page, "origin/next");
    await expect(flowOption(page, "/next-flow")).toBeVisible();
    await expect(flowOption(page, "/draft")).toHaveCount(0);

    await chooseBranch(page, "main");
    await expect(flowOption(page, "/draft")).toBeVisible();
  });
});
