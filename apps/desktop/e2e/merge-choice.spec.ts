import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeClaude } from "./fake-claude.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { git } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import { claudeStarts, sessionTerminal } from "./session-screen.js";
import { comeBackToTheApp } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const FLOW = `description: Build two parts side by side, then merge them all
version: 2
steps:
  - run: ./scripts/part.sh
    id: parts
    workspace: own
    foreach: |
      docs
      design
  - merge: all
  - run: ./scripts/check.sh
    id: check
`;

const CHECK = `#!/bin/sh
echo "checked"
`;

const FILES = {
  "logo.svg": "<svg/>\n",
  "icon.png": "\0start",
  "guide.md": "start\n",
};

const ONE_FILE = {
  docs: "rm logo.svg",
  design: "echo '<svg>design</svg>' > logo.svg",
};

const SEVERAL_FILES = {
  docs: `${ONE_FILE.docs}\nprintf '\\0docs' > icon.png`,
  design: `${ONE_FILE.design}\nprintf '\\0design' > icon.png`,
};

const TEXT_AND_BINARY = {
  docs: "echo docs > guide.md\nprintf '\\0docs' > icon.png",
  design: "echo design > guide.md\nprintf '\\0design' > icon.png",
};

const TEXT_ONLY = {
  docs: "echo docs > guide.md",
  design: "echo design > guide.md",
};

type Parts = typeof ONE_FILE;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function partScript({ docs, design }: Parts): string {
  return `#!/bin/sh
if [ "$VERDIKT_VARIANT" = docs ]; then
${docs}
else
${design}
fi
"$VERDIKT_COMMAND" output note=built
`;
}

function repoWithFiles(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  for (const [path, text] of Object.entries(FILES)) {
    writeFileSync(join(platform.root, path), text);
  }
  git(platform.root, "add", "--all");
  git(platform.root, "commit", "--quiet", "-m", "files");
  return platform;
}

function homeWithFlow(
  platform: ScriptRepo,
  parts: Parts,
  flow = FLOW,
): ReturnType<typeof prepareTestHome> {
  const home = prepareTestHome();
  scratch.push({
    ...platform,
    remove: () => {
      rmSync(home.home, { recursive: true, force: true });
    },
  });
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  writeFileSync(join(verdikt, "flows", "parts.yaml"), flow);
  for (const [script, body] of [
    ["part.sh", partScript(parts)],
    ["check.sh", CHECK],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", script), body, { mode: 0o755 });
  }
  return home;
}

function worktreeOf({ root }: ScriptRepo): string {
  const paths = git(root, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree ") && !line.includes(".lanes"))
    .map((line) => line.slice("worktree ".length));
  return paths.at(1) ?? "";
}

function textIn(platform: ScriptRepo, path: string): string | null {
  const file = join(worktreeOf(platform), path);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function says(page: Page, text: string): Locator {
  return page.getByRole("status").filter({ hasText: text });
}

function button(within: Page | Locator, name: string): Locator {
  return within.getByRole("button", { name, exact: true });
}

function mergeRow(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { name: /^merge · all parts/u });
}

async function startFlow(page: Page): Promise<void> {
  await prompt(page).fill("/parts split the work");
  await page.keyboard.press("ControlOrMeta+Enter");
}

async function stopFlow(page: Page): Promise<void> {
  await button(page, "Flow actions").click();
  await page.getByRole("menuitem", { name: "Stop flow…" }).click();
  await button(page.getByRole("dialog"), "Stop flow").click();
}

async function readsWell(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAccessibilityViolations(page, { electron: true });
  }
}

for (const { choice, logo, kept } of [
  {
    choice: "Keep design",
    logo: "<svg>design</svg>\n",
    kept: "kept logo.svg from design",
  },
  { choice: "Delete the file", logo: null, kept: "deleted logo.svg" },
]) {
  test(`a file one part deleted and another changed waits for a choice with no agent, and ${choice} writes it in one click before the flow goes on`, async () => {
    const platform = repoWithFiles();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        await startFlow(page);

        const banner = says(page, "docs deleted logo.svg, design changed it");
        await expect(banner).toBeVisible();
        await expect(banner.getByRole("button")).toHaveText([
          "Delete the file",
          "Keep design",
          "Leave design out",
        ]);
        await expect(
          page.getByRole("treeitem", { name: /Resolve the conflicts/u }),
        ).toHaveCount(0);
        await readsWell(page);

        await button(banner, choice).focus();
        await page.keyboard.press("Enter");

        await expect(banner).toBeHidden();
        await expect.poll(() => textIn(platform, "logo.svg")).toBe(logo);
        await expect(
          page.getByRole("treeitem", { name: /^check/u }),
        ).toBeVisible();
        await mergeRow(page).click();
        await expect(page.getByText(kept)).toBeVisible();
      },
      { home: homeWithFlow(platform, ONE_FILE) },
    );
  });
}

test("the files already chosen stay chosen and the others still wait once the app was closed, and the flow goes on by itself after the last one", async () => {
  const platform = repoWithFiles();
  const home = homeWithFlow(platform, SEVERAL_FILES);
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await startFlow(page);

      await expect(says(page, "0 of 2 chosen.")).toBeVisible();
      await readsWell(page);
      const logo = page.getByRole("region", { name: "logo.svg" });
      await button(logo, "Delete the file").click();

      await expect(says(page, "1 of 2 chosen.")).toBeVisible();
      await expect(logo).toBeHidden();
    },
    { home },
  );
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expect(
        page.getByRole("treeitem", { name: /1 step needs you/u }),
      ).toBeVisible();
      await mergeRow(page).click();
      await expect(says(page, "1 of 2 chosen.")).toBeVisible();
      expect(textIn(platform, "logo.svg")).toBeNull();
      const icon = page.getByRole("region", { name: "icon.png" });
      await expect(icon).toContainText("docs and design both changed icon.png");

      await button(icon, "Keep docs").click();

      await expect(
        page.getByRole("treeitem", { name: /^check/u }),
      ).toBeVisible();
      expect(textIn(platform, "icon.png")).toBe("\0docs");
      expect(textIn(platform, "logo.svg")).toBeNull();
    },
    { home },
  );
});

test("the agent resolves the text, then the flow still waits for the version of the binary file whatever the agent says", async () => {
  const platform = repoWithFiles();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await startFlow(page);

      await expectTerminalText(page, "fake claude");
      await comeBackToTheApp(page);
      expect(textIn(platform, "guide.md")).toContain("<<<<<<<");
      await expect(button(page, "Keep design")).toHaveCount(0);
      writeFileSync(join(worktreeOf(platform), "guide.md"), "both\n");
      await sessionTerminal(page).locator(".xterm-helper-textarea").focus();
      await page.keyboard.type(
        `hook Stop ${JSON.stringify({
          last_assistant_message:
            "I kept the icon of docs.\n\n<verdikt-step-done/>",
        })}`,
      );
      await page.keyboard.press("Enter");

      const banner = says(page, "docs and design both changed icon.png");
      await expect(banner).toBeVisible();
      await expect(button(page, "Next step: check")).toHaveCount(0);
      await readsWell(page);
      await button(banner, "Keep design").click();

      await expect(
        page.getByRole("treeitem", { name: /^check/u }),
      ).toBeVisible();
      expect(textIn(platform, "icon.png")).toBe("\0design");
      expect(textIn(platform, "guide.md")).toBe("both\n");
    },
    { env: fakeClaude(), home: homeWithFlow(platform, TEXT_AND_BINARY) },
  );
});

test("a flow stopped before the choice names the file, and puts the files back as they were before the merge", async () => {
  const platform = repoWithFiles();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await startFlow(page);
      await expect(button(page, "Keep design")).toBeVisible();

      await stopFlow(page);

      const left = says(page, "logo.svg still has a conflict");
      await expect(left).toBeVisible();
      await expect(button(page, "Keep design")).toHaveCount(0);
      await readsWell(page);
      await button(left, "Put the files back").click();

      await expect(left).toBeHidden();
      expect(textIn(platform, "logo.svg")).toBe(FILES["logo.svg"]);
    },
    { home: homeWithFlow(platform, ONE_FILE) },
  );
});

test("the agent a merge step names resolves its conflict, and the flow goes on", async () => {
  const platform = repoWithFiles();
  const claude = fakeClaude();
  const codex = fakeCodex(
    { reply: "I kept both.\n<verdikt-step-done/>", outputs: {} },
    { shell: "echo both > guide.md", trusts: platform.root },
  );
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await startFlow(page);

      await expect.poll(() => codexRuns().length).toBe(1);
      expect(codexRuns()[0]?.args).not.toContain("exec");
      await comeBackToTheApp(page);
      await expect(
        page.getByRole("treeitem", { name: /^check/u }),
      ).toBeVisible();
      expect(textIn(platform, "guide.md")).toBe("both\n");
      expect(claudeStarts()).toHaveLength(0);
    },
    {
      env: { ...claude, PATH: [codex, claude.PATH ?? ""].join(":") },
      home: homeWithFlow(
        platform,
        TEXT_ONLY,
        FLOW.replace("merge: all", "merge: all\n    resolve: { agent: codex }"),
      ),
    },
  );
});
