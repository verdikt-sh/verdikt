import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { worktreeOnceAdded } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  showTaskView,
  taskNeedsYou,
  taskRow,
} from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";

const PROMPT = "Compare the videos";
const SLOW_MS = 30_000;

const MEDIAN = `# The median of the views.
# inputs:
#   client: { type: text, required: true }
# outputs: [median]
echo "reading $2" >&2
printf '{"median": 7, "client": "%s"}' "$2"
`;

const PUBLISH = `# Publish a video.
# confirm: true
touch published
`;

const FETCH = `# Fetch a video.
# secrets: [VIDEO_KEY]
touch fetched
`;

interface Said {
  code: string;
  out: string;
  err: string;
}

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function writeTool(worktree: string, name: string, text: string): void {
  const path = join(worktree, ".verdikt", "tools", `${name}.sh`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
}

function dialog(page: Page, name: string): Locator {
  return page.getByRole("dialog", { name });
}

async function answer(question: Locator, name: string): Promise<void> {
  await expect(question).toBeVisible({ timeout: SLOW_MS });
  await expect(async () => {
    if ((await question.count()) > 0) {
      await question.getByRole("button", { name }).click({ timeout: 2000 });
    }
    await expect(question).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: SLOW_MS });
}

function commandLineIn(page: Page, worktree: string) {
  let typed = 0;
  return async (words: string): Promise<() => Promise<Said>> => {
    typed += 1;
    const file = (kind: string): string => `${kind}${String(typed)}`;
    const [out, err, code] = [file("out"), file("err"), file("code")];
    await focusTerminal(page);
    await page.keyboard.type(
      `shell "$VERDIKT_COMMAND" tool ${words} >${out} 2>${err}; echo $? >${code}`,
    );
    await page.keyboard.press("Enter");
    const read = (name: string): string => {
      const path = join(worktree, name);
      return existsSync(path) ? readFileSync(path, "utf8").trimEnd() : "";
    };
    return async () => {
      await expect.poll(() => read(code), { timeout: SLOW_MS }).not.toBe("");
      return { code: read(code), out: read(out), err: read(err) };
    };
  };
}

test("an agent finds the tools of its worktree and runs them, and only the user passes its questions", async () => {
  test.setTimeout(180_000);
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeTool(platform.root, "stats/median", MEDIAN);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const { taskId } = await submitSession(page, PROMPT);
    await expectTerminalText(page, "fake claude", { timeout: SLOW_MS });
    const worktree = worktreeOnceAdded(platform.root, taskId);
    writeTool(worktree, "stats/median", MEDIAN);
    writeTool(worktree, "videos/publish", PUBLISH);
    writeTool(worktree, "videos/fetch", FETCH);
    const type = commandLineIn(page, worktree);

    await test.step("it lists them, and is told the closest name of a wrong one", async () => {
      const list = await type("list");
      await expect(list()).resolves.toEqual({
        code: "0",
        out: "stats/   median\nvideos/  fetch, publish",
        err: "",
      });
      const wrong = await type("run stats/medain --client nova");
      const { code, err } = await wrong();
      expect(code).toBe("1");
      expect(err).toContain("Did you mean stats/median?");
    });

    await test.step("its first run asks the user, who keeps trusting it while it is edited", async () => {
      const first = await type("run stats/median --client nova");
      const trust = dialog(page, "Trust the new tool stats/median?");
      await expect(trust).toBeVisible({ timeout: SLOW_MS });
      await expect(
        trust.getByRole("checkbox", {
          name: "Keep trusting it while Claude edits it in this task",
        }),
      ).toBeChecked();
      await answer(trust, "Trust and run");
      await expect(first()).resolves.toEqual({
        code: "0",
        out: '{"median": 7, "client": "nova"}',
        err: "reading nova",
      });

      writeTool(worktree, "stats/median", MEDIAN.replace("7", "8"));
      const second = await type("run stats/median --client orbit");
      await expect(second()).resolves.toMatchObject({
        code: "0",
        out: '{"median": 8, "client": "orbit"}',
      });
    });

    await test.step("a no to confirm: runs nothing", async () => {
      const run = await type("run videos/publish");
      await answer(
        dialog(page, "Trust the new tool videos/publish?"),
        "Trust and run",
      );
      await answer(
        dialog(page, "Claude wants to run videos/publish"),
        "Don't run",
      );
      await expect(run()).resolves.toEqual({
        code: "1",
        out: "",
        err: "You chose not to run it.",
      });
      expect(existsSync(join(worktree, "published"))).toBe(false);
    });

    await test.step("a missing key is asked of the user, never of the agent", async () => {
      const run = await type("run videos/fetch");
      await answer(
        dialog(page, "Trust the new tool videos/fetch?"),
        "Trust and run",
      );
      await answer(dialog(page, "videos/fetch needs VIDEO_KEY"), "Don't run");
      await expect(run()).resolves.toEqual({
        code: "1",
        out: "",
        err: "VIDEO_KEY is missing.",
      });
      expect(existsSync(join(worktree, "fetched"))).toBe(false);
    });

    await test.step("a call from a task that is not on screen waits there for the user", async () => {
      writeTool(worktree, "stats/mean", "echo 5\n");
      const run = await type("run stats/mean");
      const trust = dialog(page, "Trust the new tool stats/mean?");
      await expect(trust).toBeVisible({ timeout: SLOW_MS });
      await answer(trust, "Don't run");
      await expect(run()).resolves.toMatchObject({ code: "1" });

      await focusTerminal(page);
      await page.keyboard.type(
        'shell sleep 3; "$VERDIKT_COMMAND" tool run stats/mean >mean; echo $? >mean-code',
      );
      await page.keyboard.press("Enter");
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Flows" })
        .click();
      await expect(taskNeedsYou(page, PROMPT)).toBeVisible({
        timeout: SLOW_MS,
      });
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await taskRow(page, PROMPT).click();
      await answer(trust, "Trust and run");
      await expect
        .poll(() => readFileSync(join(worktree, "mean"), "utf8"), {
          timeout: SLOW_MS,
        })
        .toBe("5\n");
    });

    await test.step("the task shows the tools it used, and who ran them", async () => {
      await showTaskView(page, PROMPT);
      const used = page.getByRole("region", { name: /^Tools used/u });
      await expect(used).toContainText("stats/median");
      await used.getByRole("link", { name: /^stats\/median/u }).click();
      const runs = page.getByRole("list", { name: "Last runs" });
      await expect(runs.getByRole("listitem")).toHaveCount(2);
      await expect(runs.getByRole("listitem").first()).toContainText("Claude");
    });
  });
});
