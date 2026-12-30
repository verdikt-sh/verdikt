import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { openDocument } from "./comments-screen.js";
import {
  cleanCreatedTasks,
  type CreatedTask,
  createTask,
} from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { codexRuns, fakeCodex } from "./fake-codex.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { commentThread, writeTaskDocument } from "./reader-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { taskNeedsYou } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const SENTENCE = "Throttle by key.";
const TITLE = "Fix the login";
const ALLOWED_AFTER_MS = 500;
const CODEX_FIRST = `description: Review with Codex first
steps:
  - skill: review
    agent: codex
`;

const scratch: ScriptRepo[] = [];

let commands = 0;

test.afterEach(() => {
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
});

function inApp(use: Parameters<typeof withApp>[1]): Promise<unknown> {
  return withApp(test.info().outputPath("user-data"), use, {
    env: fakeClaude(),
  });
}

async function openSession(
  app: ElectronApplication,
  page: Page,
): Promise<CreatedTask> {
  const created = await createTask(app, page, TITLE);
  await page.goBack();
  await expectTerminalText(page, "fake claude");
  return created;
}

async function agentRuns(
  page: Page,
  command: string,
): Promise<() => string | null> {
  commands += 1;
  const file = test.info().outputPath(`command-${String(commands)}.txt`);
  await focusTerminal(page);
  await page.keyboard.type(
    `shell ${command} >'${file}' 2>&1; echo "exit:$?" >>'${file}'`,
  );
  await page.keyboard.press("Enter");
  return () => {
    const said = existsSync(file) ? readFileSync(file, "utf8") : "";
    return /exit:\d+\n$/u.test(said) ? said : null;
  };
}

async function agentSaid(page: Page, command: string): Promise<string> {
  const said = await agentRuns(page, command);
  await expect.poll(said, { timeout: 30_000 }).not.toBeNull();
  return said() ?? "";
}

function question(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: "Claude wants to" });
}

async function answer(page: Page, name: string): Promise<void> {
  await expect(question(page)).toBeVisible();
  await page.waitForTimeout(ALLOWED_AFTER_MS);
  await question(page).getByRole("button", { name }).press("Enter");
  await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
}

test("an agent finds what it can do by itself, and comments in the user's name with its own beside", async () => {
  await inApp(async (app) => {
    const page = await app.firstWindow();
    const { taskFolder } = await openSession(app, page);
    writeTaskDocument(taskFolder, "plan.md", `# The plan\n\n${SENTENCE}\n`);

    const nouns = await agentSaid(page, "verdikt help");
    expect(nouns).toContain("exit:0");
    expect(nouns).toMatch(/^\s+comment\b/mu);
    expect(await agentSaid(page, "verdikt help comment")).toContain(
      "comment add",
    );

    await expect
      .poll(() => agentSaid(page, "verdikt document list"))
      .toContain("plan.md");
    expect(
      await agentSaid(
        page,
        `verdikt comment add plan.md "Which key?" --quote "${SENTENCE}"`,
      ),
    ).toContain("exit:0");
    await expect(question(page)).toHaveCount(0);
    expect(await agentSaid(page, "verdikt comment list plan.md")).toContain(
      "via Claude",
    );

    await openDocument(page, "plan.md");
    await page
      .getByRole("button", { name: "1 comment on this passage" })
      .click();
    await expect(commentThread(page, SENTENCE)).toContainText("via Claude");
  });
});

test("what cannot be undone waits for the user, under the terminal, and Verdikt does it once allowed", async () => {
  await inApp(async (app) => {
    const page = await app.firstWindow();
    const { taskFolder } = await openSession(app, page);
    writeTaskDocument(taskFolder, "plan.md", `# The plan\n\n${SENTENCE}\n`);
    const plan = join(taskFolder, "plan.md");
    await expect
      .poll(() => agentSaid(page, "verdikt document list"))
      .toContain("plan.md");

    const denied = await agentRuns(page, "verdikt document delete plan.md");
    await expect(question(page)).toContainText("plan.md");
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
    expect(denied()).toBeNull();
    await answer(page, "Deny");
    await expect.poll(denied).toContain("exit:1");
    await expect(question(page)).toHaveCount(0);
    expect(existsSync(plan)).toBe(true);

    const left = await agentSaid(
      page,
      "verdikt document delete plan.md --yes --timeout 2s",
    );
    expect(left).toContain("exit:3");
    expect(left).toContain("verdikt question show");
    expect(existsSync(plan)).toBe(true);
    await answer(page, "Allow");
    await expect.poll(() => existsSync(plan)).toBe(false);
    await expect(question(page)).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a Codex step, which reaches no port, finds the command and comments in the user's name with its own beside", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const flows = join(platform.root, ".verdikt", "flows");
  const review = join(platform.root, ".claude", "skills", "review");
  mkdirSync(flows, { recursive: true });
  mkdirSync(review, { recursive: true });
  writeFileSync(join(flows, "codex-first.yaml"), CODEX_FIRST);
  writeFileSync(join(review, "SKILL.md"), "Do the review.\n");
  commitAll(platform.root, "add the skill and the flow");
  const said = test.info().outputPath("codex-said.txt");
  const codexBin = fakeCodex(
    { reply: "Reviewed.", outputs: {} },
    {
      trusts: platform.root,
      shell: [
        `exec >'${said}' 2>&1`,
        "verdikt help",
        `printf '# The plan\\n\\n${SENTENCE}\\n' >"$(verdikt task show --json | grep -o '[^"]*/task.md' | head -1 | sed 's/task.md$/plan.md/')"`,
        "for tried in 1 2 3 4 5 6 7 8 9 10; do verdikt document list | grep -q plan.md && break; sleep 1; done",
        `verdikt comment add plan.md 'Which key?' --quote '${SENTENCE}'`,
        "verdikt comment list plan.md",
        'echo "exit:$?"',
      ].join("\n"),
    },
  );
  const claude = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, "/codex-first the plan");

      await expect.poll(() => codexRuns().length).toBe(1);
      const [run] = codexRuns();
      expect(run?.args.join(" ")).toContain("`verdikt help` shows what");
      expect(run?.args.join(" ")).toContain("writable_roots");
      await expect
        .poll(() => (existsSync(said) ? readFileSync(said, "utf8") : ""), {
          timeout: 60_000,
        })
        .toContain("exit:0");
      expect(readFileSync(said, "utf8")).toContain("via Codex");
    },
    { env: { ...claude, PATH: `${codexBin}:${claude.PATH ?? ""}` } },
  );
});
