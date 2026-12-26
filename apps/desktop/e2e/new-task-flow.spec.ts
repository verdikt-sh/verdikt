import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { createGitRepo, git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  continueWithoutFlow,
  expectFolds,
  fakeClaude,
  flowOption,
  heading,
  openNewTask,
  outsideAnyRepo,
  pressNewTask,
  prompt,
  removeScratch,
  scanBothThemes,
} from "./new-task-screen.js";

test.afterEach(removeScratch);

const SHIP = [
  "description: Research, then build.",
  "inputs:",
  "  issue: { type: text, required: true, label: Issue }",
  "steps:",
  "  - skill: research",
  '    args: "${{ inputs.issue }}"',
  "    then: goes-on",
  "  - skill: implement",
].join("\n");

function repoWithShipFlow(): string {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  for (const skill of ["research", "implement"]) {
    mkdirSync(join(repo, ".claude", "skills", skill), { recursive: true });
    writeFileSync(
      join(repo, ".claude", "skills", skill, "SKILL.md"),
      `Do the ${skill}.\n`,
    );
  }
  mkdirSync(join(repo, ".verdikt", "flows"), { recursive: true });
  writeFileSync(join(repo, ".verdikt", "flows", "ship-feature.yaml"), SHIP);
  return repo;
}

function repoWithScriptFlow(name: string, flow: readonly string[]): string {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  mkdirSync(join(repo, ".verdikt", "flows"), { recursive: true });
  writeFileSync(
    join(repo, ".verdikt", "flows", `${name}.yaml`),
    `${flow.join("\n")}\n`,
  );
  writeFileSync(join(repo, "say.sh"), "#!/bin/sh\necho said\n", {
    mode: 0o755,
  });
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "add the flow");
  return repo;
}

async function readFlowsSlowly(page: Page, ms: number): Promise<void> {
  await page.evaluate((delay) => {
    const { prototype } = MessagePort;
    const send = Reflect.get(prototype, "postMessage") as (
      ...sent: unknown[]
    ) => void;
    Reflect.set(
      prototype,
      "postMessage",
      function slowly(this: MessagePort, ...sent: unknown[]) {
        if (JSON.stringify(sent[0]).includes("/flow/get")) {
          setTimeout(() => {
            send.apply(this, sent);
          }, delay);
          return;
        }
        send.apply(this, sent);
      },
    );
  }, ms);
}

function placeOfPanel(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector("main [data-slot=card]");
    if (panel === null) {
      throw new Error("The panel is not on screen.");
    }
    const { x, y, width, height } = panel.getBoundingClientRect();
    const scrolls = [document.documentElement, panel.closest("main")].some(
      (area) => area !== null && area.scrollHeight > area.clientHeight,
    );
    return { x, y, width, height, scrolls };
  });
}

test("New task lists the flows of the repository, opens one with ↵, and asks only for the inputs the flow declares", async () => {
  const repo = repoWithShipFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await expect(prompt(page)).toBeVisible();

      await pressNewTask(app);
      await expect(heading(page)).toBeVisible();
      await expect(flowOption(page, "/ship-feature")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.getByRole("combobox")).toBeFocused();
      await scanBothThemes(page);

      await page.keyboard.press("ArrowUp");
      await expect(continueWithoutFlow(page)).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("link", { name: /^Continue with \/ship-feature/u }),
      ).toBeVisible();
      await page.keyboard.press("Enter");
      const form = page.getByRole("form", { name: "Inputs of /ship-feature" });
      await expect(form.getByLabel(/^Issue/u)).toBeFocused();
      await expect(prompt(page)).toHaveCount(0);
      await scanBothThemes(page);

      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(form).toContainText("/ship-feature needs its Issue.");

      await page.keyboard.type("NW-482");
      await page.keyboard.press("Escape");
      await expect(flowOption(page, "/ship-feature")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(form.getByLabel(/^Issue/u)).toHaveValue("NW-482");

      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/sessions\//u);
    },
    { env: fakeClaude() },
  );
});

test("what is typed after ↵ is kept while the flow is read, ⌘↵ included", async () => {
  const repo = repoWithShipFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await page.reload();
      await readFlowsSlowly(page, 2000);
      await pressNewTask(app);
      await expect(flowOption(page, "/ship-feature")).toBeVisible();

      await page.keyboard.press("Enter");
      await page.keyboard.type("NW-482");
      const form = page.getByRole("form", { name: "Inputs of /ship-feature" });
      await expect(
        form.getByRole("button", { name: /^Launch/u }),
      ).toBeEnabled();
      await expect(form.getByLabel(/^Issue/u)).toBeFocused();
      await expect(form.getByLabel(/^Issue/u)).toHaveValue("NW-482");
      await expect(page.getByRole("list", { name: "Steps" })).toHaveCount(0);
      await scanBothThemes(page);
      await expect(page.getByRole("list", { name: "Steps" })).toBeVisible();
      await expect(form.getByLabel(/^Issue/u)).toBeFocused();
      await expect(form.getByLabel(/^Issue/u)).toHaveValue("NW-482");

      await page.reload();
      await readFlowsSlowly(page, 2000);
      await pressNewTask(app);
      await expect(flowOption(page, "/ship-feature")).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.type("NW-483");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/sessions\//u);
    },
    { env: fakeClaude() },
  );
});

test("the panel keeps its place and the page never scrolls, from the list of 36 flows to a form and to No flow, in a large and a small window", async () => {
  const repo = repoWithShipFlow();
  for (let at = 1; at < 36; at += 1) {
    writeFileSync(
      join(repo, ".verdikt", "flows", `z${String(at)}.yaml`),
      `description: ${"A long line of text. ".repeat(12)}\n${SHIP.slice(SHIP.indexOf("inputs:"))}\n`,
    );
  }
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      for (const [width, height] of [
        [1440, 900],
        [720, 480],
      ] as const) {
        await app.evaluate(
          ({ BrowserWindow }, size) => {
            BrowserWindow.getAllWindows()[0]?.setContentSize(
              size.width,
              size.height,
            );
          },
          { width, height },
        );
        await expect
          .poll(() => page.evaluate(() => window.innerWidth))
          .toBe(width);
        await pressNewTask(app);
        await expect(flowOption(page, "/ship-feature")).toBeVisible();
        const place = await placeOfPanel(page);
        expect(place.scrolls).toBe(false);

        await page.keyboard.press("ArrowUp");
        for (let down = 0; down < 36; down += 1) {
          await page.keyboard.press("ArrowDown");
        }
        await expect(flowOption(page, "/z9")).toBeInViewport();
        expect(await placeOfPanel(page)).toEqual(place);

        await page.keyboard.press("Enter");
        await expect(page.getByLabel(/^Issue/u)).toBeFocused();
        expect(await placeOfPanel(page)).toEqual(place);

        await page.keyboard.press("Escape");
        await flowOption(page, "No flow").click();
        await page.keyboard.press("Enter");
        await expect(prompt(page)).toBeFocused();
        expect(await placeOfPanel(page)).toEqual(place);
      }
    },
    { env: fakeClaude() },
  );
});

test("a flow that misses a secret and an approval asks for both in one window, then starts without leaving New task for Settings", async () => {
  const repo = repoWithScriptFlow("deploy", [
    "description: Deploy the app.",
    "steps:",
    "  - run: ./say.sh",
    "    id: say",
    "    secrets: [DEPLOY_TOKEN]",
  ]);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await pressNewTask(app);
      await expect(flowOption(page, "/deploy")).toBeVisible();

      await page.keyboard.press("ControlOrMeta+Enter");
      const asked = page.getByRole("dialog", {
        name: "/deploy needs a secret",
      });
      const secret = asked.getByLabel("DEPLOY_TOKEN");
      await expect(secret).toBeFocused();
      await expect(secret).toHaveAttribute("type", "password");
      await expect(asked).toContainText("echo said");
      await scanBothThemes(page);

      await page.keyboard.type("short");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(asked).toContainText(
        "A secret holds at least 8 characters, so it can be masked.",
      );
      await page.keyboard.type("-but-long-enough");
      await page.keyboard.press("ControlOrMeta+Enter");

      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/runs\//u);
      await expect(page.getByText("said", { exact: true })).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("a flow with task: false runs in the checkout with no worktree, says so in Tasks, and is archived and restored with the files of the checkout untouched", async () => {
  const repo = repoWithScriptFlow("here", [
    "task: false",
    "steps:",
    "  - run: ./say.sh",
    "    id: say",
  ]);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      writeFileSync(join(repo, "draft.txt"), "not committed\n");
      const before = [git(repo, "status", "--porcelain"), git(repo, "branch")];
      await pressNewTask(app);
      await expect(flowOption(page, "/here")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("button", { name: /^Launch/u }),
      ).toBeFocused();
      await expect(
        page.getByText("Runs in your checkout, with no worktree."),
      ).toBeVisible();
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page.getByRole("dialog")).toContainText("echo said");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(page.getByText("said", { exact: true })).toBeVisible();

      const row = page
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 1, name: "/here, in your checkout" });
      await expect(row).toBeVisible();
      expect(git(repo, "worktree", "list").split("\n")).toHaveLength(1);

      await row.getByRole("link").first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Archive" }).click();
      const archive = page.getByRole("dialog");
      await expect(archive).toContainText("are kept as they are");
      await expect(archive).not.toContainText("worktree");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(row).toHaveCount(0);
      await page.getByRole("link", { name: "Archived" }).click();
      await page.getByRole("button", { name: /^Restore/u }).click();
      await expect(row).toBeVisible();

      expect([git(repo, "status", "--porcelain"), git(repo, "branch")]).toEqual(
        before,
      );
      expect(readFileSync(join(repo, "draft.txt"), "utf8")).toBe(
        "not committed\n",
      );
    },
    { env: fakeClaude() },
  );
});

test("a long prompt of a step folds behind Show more in the list and in the graph, and a short one does not", async () => {
  const repo = repoWithShipFlow();
  const long = "Read the issue, then list what must change. ".repeat(40);
  writeFileSync(
    join(repo, ".verdikt", "flows", "ship-feature.yaml"),
    [
      "steps:",
      "  - skill: research",
      `    args: "${long}"`,
      "  - skill: implement",
      '    args: "Build it."',
    ].join("\n"),
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, repo);
    await pressNewTask(app);
    const preview = page.getByRole("region", { name: "Preview" });
    const detail = preview.getByRole("definition").first();
    const more = preview.getByRole("button", { name: "Show more" });

    await preview.getByRole("button", { name: /research/u }).click();
    await expectFolds(detail, detail.getByRole("paragraph"));
    await scanBothThemes(page);
    await preview.getByRole("button", { name: /implement/u }).click();
    await expect(detail).toHaveText("Build it.");
    await expect(more).toHaveCount(0);

    await preview.getByRole("button", { name: "Graph" }).click();
    await preview.getByRole("button", { name: /research/u }).click();
    await expectFolds(detail, detail.getByRole("paragraph"));
    await preview.getByRole("button", { name: /implement/u }).click();
    await expect(detail).toHaveText("Build it.");
    await expect(more).toHaveCount(0);

    await page.keyboard.press("ArrowUp");
    await expect(flowOption(page, "No flow")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
