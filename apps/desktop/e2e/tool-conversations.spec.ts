import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { APP_URL, reopenApp, sidebar } from "./server-screen.js";
import { claudeStarts, resumeButton } from "./session-screen.js";
import { typeHook } from "./session-status-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";
import { answer, dialog, toolCommandsIn } from "./tool-command-screen.js";

const NAME = "clients/count";
const REQUEST = "Count how many clients we have";
const CHANGE = "Say the plan too";
const APP_OPENED_TWICE = 240_000;

const FIRST = `#!/usr/bin/env bash
# Count the clients.
#
# outputs: [count]

echo '{"count": 3}'
`;

const FIXED = FIRST.replace('"count": 3', '"count": 4');

const WITH_KEY = FIXED.replace(
  "# outputs: [count]",
  "# outputs: [count]\n# secrets: [NORTHWIND_KEY]",
);

const CAPTIONS = "videos/captions";
const KEEP = "Keep trusting it while Claude edits it in this task";

const READS = `# Read the captions of a video.
#
# inputs:
#   video: { type: text, required: true }
# secrets: [VIDEO_API_KEY]

touch ran
printf 'captions of %s' "$2"
`;

const SAVES = `# Read the captions of a video.
#
# inputs:
#   video: { type: text, required: true }
# outputs: [captions, file]
# secrets: [VIDEO_API_KEY]

touch "saved-$2"
printf '{"captions": 2, "file": "saved-%s"}' "$2"
`;

const SENDS = SAVES.replace(
  "secrets: [VIDEO_API_KEY]",
  "secrets: [VIDEO_API_KEY, MY_API_KEY]",
).replace("touch", "touch sent\ntouch");

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function claudeWrites(folder: string, text: string, name = NAME): string {
  const path = join(folder, ".verdikt", "tools", `${name}.sh`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
  return path;
}

async function openTools(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Flows" })
    .click();
  await page.getByRole("tab", { name: /^Tools/u }).click();
}

function conversationRows(page: Page): Locator {
  return page
    .getByRole("list", { name: "Tool conversations" })
    .getByRole("listitem");
}

function conversationIdOf(page: Page): string {
  return new URL(page.url()).searchParams.get("conversation") ?? "";
}

function toolPane(page: Page): Locator {
  return page.getByRole("region", { name: "Tool", exact: true });
}

function runForm(page: Page, name = NAME): Locator {
  return toolPane(page).getByRole("form", { name: `Run ${name}` });
}

async function writingCaptions(
  play: (stage: {
    page: Page;
    root: string;
    write: (text: string) => void;
    run: ReturnType<typeof toolCommandsIn>;
  }) => Promise<void>,
): Promise<void> {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const { root } = platform;
  writeFileSync(
    join(root, ".env"),
    "VIDEO_API_KEY=key-of-the-videos\nMY_API_KEY=key-of-our-api\n",
  );
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, root);
    await openTools(page);
    await page.getByRole("link", { name: "New tool" }).first().click();
    await page.getByRole("textbox", { name: "Name" }).fill(CAPTIONS);
    await page
      .getByRole("textbox", { name: "What the tool should do" })
      .fill("Read the captions of a video, then try it");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect.poll(() => conversationIdOf(page)).not.toBe("");
    await expectTerminalText(page, "fake claude");
    await play({
      page,
      root,
      write: (text) => {
        claudeWrites(root, text, CAPTIONS);
      },
      run: toolCommandsIn(page, root),
    });
  });
}

async function expectCount(page: Page, count: number): Promise<void> {
  const result = page.getByRole("region", { name: /^Result/u });
  await expect(result).toContainText("Passed");
  await expect(result).toContainText(`count${String(count)}`);
}

test("Claude writes a new tool in a conversation of its own, tried beside it: a fix is not asked again, one more key is, and a relaunch forgets the trust", async () => {
  test.setTimeout(APP_OPENED_TWICE);
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const userData = test.info().outputPath("user-data");
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await openTools(page);
    await page.getByRole("link", { name: "New tool" }).first().click();
    await page.getByRole("textbox", { name: "Name" }).fill(NAME);
    await page
      .getByRole("textbox", { name: "What the tool should do" })
      .fill(REQUEST);
    await expectNoAccessibilityViolations(page, { electron: true });

    await page.getByRole("button", { name: "What Claude is told" }).click();
    const told = page.getByRole("region", { name: "What Claude is told" });
    await expect(told).toContainText(".verdikt/tools");
    const guide = ((await told.textContent()) ?? "").trim();
    await expectNoAccessibilityViolations(page, { electron: true });
    await page.keyboard.press("Escape");
    await expect(told).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+Enter");
    await expect.poll(() => conversationIdOf(page)).not.toBe("");
    const conversation = conversationIdOf(page);
    await expectTerminalText(page, "fake claude");
    const prompt = claudeStarts().at(-1)?.args.at(-1) ?? "";
    expect(prompt).toContain(guide);
    expect(prompt).toContain(REQUEST);
    expect(claudeStarts().at(-1)?.cwd).toBe(platform.root);

    await typeHook(page, "UserPromptSubmit", { prompt: REQUEST });
    await expect(toolPane(page)).toContainText("Claude is writing the tool…");
    await expect(conversationRows(page)).toHaveCount(1);
    await expect(conversationRows(page)).toContainText(NAME);
    await expect(
      sidebar(page).getByRole("tree", { name: "Tasks" }).getByRole("treeitem"),
    ).toHaveCount(0);

    const file = claudeWrites(platform.root, FIRST);
    await expect(toolPane(page)).toContainText("Claude is at work…");
    await expectNoAccessibilityViolations(page, { electron: true });
    await runForm(page)
      .getByRole("button", { name: /^Trust and run/u })
      .click();
    await expectCount(page, 3);

    claudeWrites(platform.root, FIXED);
    await toolPane(page).getByRole("button", { name: "Script" }).click();
    await expect(toolPane(page)).toContainText('"count": 4');
    await toolPane(page)
      .getByRole("button", { name: "Run", exact: true })
      .click();
    await expect(async () => {
      await runForm(page).getByRole("button", { name: /^Run/u }).click();
      await expect(
        page.getByRole("region", { name: /^Result/u }),
      ).toContainText("count4", { timeout: 3000 });
    }).toPass();
    await expectCount(page, 4);

    claudeWrites(platform.root, WITH_KEY);
    await expect(
      runForm(page).getByRole("button", { name: /^Save, trust and run/u }),
    ).toBeDisabled();
    await expect(toolPane(page)).toContainText("NORTHWIND_KEY");
    await expect(toolPane(page)).toContainText("Changed");
    await expectNoAccessibilityViolations(page, { electron: true });

    claudeWrites(platform.root, FIXED);
    await expect(
      runForm(page).getByRole("button", { name: /^Run/u }),
    ).toBeEnabled();
    await focusTerminal(page);
    await typeHook(page, "Stop", { last_assistant_message: "Done." });
    await expect(toolPane(page)).toContainText("Checked, no problem");

    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(conversationRows(page)).toHaveCount(0);
    await page
      .getByRole("region", { name: "Notifications" })
      .getByRole("listitem")
      .filter({ hasText: "Conversation archived" })
      .getByRole("button", { name: "Undo" })
      .click();
    await expect.poll(() => conversationIdOf(page)).toBe(conversation);
    await expectTerminalText(page, "fake claude");
    expect(existsSync(file)).toBe(true);
  });

  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await conversationRows(page).getByRole("link").click();
    await expectTerminalText(page, "fake claude");
    await expect(resumeButton(page)).toHaveCount(0);
    await expect(
      runForm(page).getByRole("button", { name: /^Trust and run/u }),
    ).toBeEnabled();
  });
});

test("Edit with Claude changes a personal tool with no repository connected, and comes back to its last conversation", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    claudeWrites(home, FIRST);
    await openTools(page);
    const row = page
      .getByRole("list", { name: "Personal" })
      .getByRole("link", { name: /^count/u });
    await row.click();
    await page.getByRole("link", { name: "Edit with Claude" }).click();
    const field = page.getByRole("textbox", {
      name: `What should change in ${NAME}?`,
    });
    await expect(field).toBeFocused();
    await expectNoAccessibilityViolations(page, { electron: true });
    await page.keyboard.type(CHANGE);
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect.poll(() => conversationIdOf(page)).not.toBe("");
    const conversation = conversationIdOf(page);
    await expectTerminalText(page, "fake claude");

    await openTools(page);
    await row.click();
    await page.getByRole("link", { name: "Edit with Claude" }).click();
    await expect.poll(() => conversationIdOf(page)).toBe(conversation);

    await page.getByRole("link", { name: "New conversation" }).click();
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", { level: 1, name: NAME }),
    ).toBeVisible();
    expect(page.url().startsWith(`${APP_URL}flows/tools/`)).toBe(true);
  });
});

test("Claude tries the tool it writes: one yes covers its next versions, until one gets another key", async () => {
  await writingCaptions(async ({ page, root, write, run }) => {
    write(READS);
    const check = await run(`check ${CAPTIONS}`);
    await expect(check()).resolves.toEqual({
      code: "0",
      out: "1 input, 1 secret. No problem.",
      err: "",
    });

    const guide = await run("guide");
    expect((await guide()).out).toContain("Before you write one");

    const first = await run(`run ${CAPTIONS} --video 8841`);
    const trust = dialog(page, `Trust the new tool ${CAPTIONS}?`);
    await expect(trust).toContainText("Claude wrote it in this task.");
    await expect(trust.getByRole("checkbox", { name: KEEP })).toBeChecked();
    await expect(page.locator("section[aria-label=Tool]")).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });
    await answer(trust, "Trust and run");
    await expect(first()).resolves.toMatchObject({
      code: "0",
      out: "captions of 8841",
    });

    write(SAVES);
    const second = await run(`run ${CAPTIONS} --video 8841`);
    await expect(second()).resolves.toMatchObject({
      code: "0",
      out: '{"captions": 2, "file": "saved-8841"}',
    });

    write(SENDS);
    const third = await run(`run ${CAPTIONS} --video 8841`);
    const again = dialog(page, `Trust the changed tool ${CAPTIONS}?`);
    await expect(again).toContainText("it now gets MY_API_KEY");
    expect(existsSync(join(root, "sent"))).toBe(false);
    await answer(again, "Trust and run");
    await expect(third()).resolves.toMatchObject({ code: "0" });
    expect(existsSync(join(root, "sent"))).toBe(true);
  });
});

test("a no to the tool Claude writes runs nothing and keeps its file; what the user runs beside it is not a yes for Claude", async () => {
  await writingCaptions(async ({ page, root, write, run }) => {
    write(READS);
    const first = await run(`run ${CAPTIONS} --video 8841`);
    const trust = dialog(page, `Trust the new tool ${CAPTIONS}?`);
    await answer(trust, "Don't run");
    await expect(first()).resolves.toEqual({
      code: "1",
      out: "",
      err: "You chose not to run it.",
    });
    expect(existsSync(join(root, "ran"))).toBe(false);
    await expect(runForm(page, CAPTIONS)).toBeVisible();

    const second = await run(`run ${CAPTIONS} --video 8841`);
    await expect(trust).toBeVisible();
    await expect(async () => {
      await trust.getByRole("checkbox", { name: KEEP }).uncheck();
    }).toPass();
    await answer(trust, "Trust and run");
    await expect(second()).resolves.toMatchObject({ code: "0" });

    write(SAVES);
    const form = runForm(page, CAPTIONS);
    await form.getByRole("textbox", { name: /^video/u }).fill("8842");
    await form.getByRole("button", { name: /^Trust and run/u }).click();
    await expect.poll(() => existsSync(join(root, "saved-8842"))).toBe(true);

    write(SAVES.replace("touch", "echo reading >&2\ntouch"));
    const third = await run(`run ${CAPTIONS} --video 8843`);
    await answer(
      dialog(page, `Trust the changed tool ${CAPTIONS}?`),
      "Don't run",
    );
    await expect(third()).resolves.toMatchObject({ code: "1" });
    expect(existsSync(join(root, "saved-8843"))).toBe(false);
  });
});

test("a no to one more key keeps the trust in the version from before it", async () => {
  await writingCaptions(async ({ page, root, write, run }) => {
    write(READS);
    const first = await run(`run ${CAPTIONS} --video 8841`);
    await answer(
      dialog(page, `Trust the new tool ${CAPTIONS}?`),
      "Trust and run",
    );
    await expect(first()).resolves.toMatchObject({ code: "0" });

    write(SENDS);
    const second = await run(`run ${CAPTIONS} --video 8841`);
    await answer(
      dialog(page, `Trust the changed tool ${CAPTIONS}?`),
      "Don't run",
    );
    await expect(second()).resolves.toMatchObject({
      code: "1",
      err: "You chose not to run it.",
    });
    expect(existsSync(join(root, "sent"))).toBe(false);

    write(SAVES);
    const third = await run(`run ${CAPTIONS} --video 8841`);
    await expect(third()).resolves.toMatchObject({
      code: "0",
      out: '{"captions": 2, "file": "saved-8841"}',
    });
  });
});
