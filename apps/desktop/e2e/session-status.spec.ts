import { rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { fakeClaudeState, hookedLater } from "./fake-claude.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import type { ScriptRepo } from "./script-tasks.js";
import { openOrganization, reopenApp } from "./server-screen.js";
import { sessionRow, sessionTerminal } from "./session-screen.js";
import {
  comeBackToTheApp,
  glyphOf,
  headerGlyph,
  leaveTheApp,
  markUnreadItem,
  showTaskView,
  startHookedSession,
  taskNeedsYou,
  taskRow,
  typeBigHook,
  typeCrash,
  typeHook,
} from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Fix the login";
const BASH = { tool_name: "Bash", tool_input: { command: "rm -rf build" } };
const EIGHT_MIB = 8 * 1024 * 1024;
const REPLY_ENDS_IN_SETTINGS_MS = 3000;
const FIRST_BATCH_LATE_MS = 2000;
const AFTER_FIRST_BATCH_MS = 500;
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function startSession(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  scratch.push(await startHookedSession(app, page, TITLE));
}

async function startWorking(page: Page): Promise<void> {
  await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
  await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
    "Working",
  );
}

async function glyphAnimations(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          ({ effect }) =>
            effect instanceof KeyframeEffect &&
            effect.target !== null &&
            effect.target.closest(".glyph-wave") !== null,
        ).length,
  );
}

async function askPermission(page: Page): Promise<void> {
  await typeHook(page, "PreToolUse", { ...BASH, tool_use_id: "tool-1" });
  await typeHook(page, "PermissionRequest", BASH);
  await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
    "Needs input",
  );
}

async function selectTheSessionRow(page: Page): Promise<void> {
  await showTaskView(page, TITLE);
  await page.keyboard.press("ArrowDown");
  await expect(sessionRow(page, TITLE)).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

async function markUnreadFromTheSessionMenu(page: Page): Promise<void> {
  await sessionRow(page, TITLE).click({ button: "right" });
  await expect(markUnreadItem(page)).toContainText("U");
  await markUnreadItem(page).click();
}

async function endReplyUnseen(page: Page): Promise<void> {
  await startWorking(page);
  await leaveTheApp(page);
  await typeHook(page, "Stop");
  await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName("Unread");
}

test("a prompt shows Working on the session's row and in the header, and does not make its task bold", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);

    await startWorking(page);

    await expect(headerGlyph(page)).toHaveAccessibleName("Working");
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
    await expect(taskRow(page, TITLE)).not.toHaveAttribute("data-needs-you");
  });
});

test("Working stands still while the window is not focused, for a reply that starts there too, and moves again on focus", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);
    await expect.poll(() => glyphAnimations(page)).toBeGreaterThan(0);

    await leaveTheApp(page);
    await expect.poll(() => glyphAnimations(page)).toBe(0);
    await expect(headerGlyph(page)).toHaveAccessibleName("Working");
    await expect(headerGlyph(page)).toBeVisible();

    await typeHook(page, "Stop");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await startWorking(page);
    expect(await glyphAnimations(page)).toBe(0);

    await comeBackToTheApp(page);
    await expect.poll(() => glyphAnimations(page)).toBeGreaterThan(0);
  });
});

test("a permission request shows Needs input and makes the task bold with its dot", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);

    await askPermission(page);

    await expect(headerGlyph(page)).toHaveAccessibleName("Needs input");
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
    await expect(taskRow(page, TITLE)).toHaveAttribute(
      "data-needs-you",
      "true",
    );
  });
});

test("a claude that waits for an answer before it starts shows Needs input, until it goes on", async () => {
  const env = { FAKE_AGENT_STATUS_PROBE: "1" };
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await startSession(app, page);
      await expectTerminalText(page, "status-probe:answered");

      await page.keyboard.type("status blocked");
      await page.keyboard.press("Enter");

      await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
        "Needs input",
      );
      await expect(taskNeedsYou(page, TITLE)).toBeVisible();

      await page.keyboard.type("status working");
      await page.keyboard.press("Enter");

      await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
      await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
    },
    { env },
  );
});

test("the next tool clears Needs input back to Working, and the task is no longer bold", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);
    await askPermission(page);

    await typeHook(page, "PreToolUse", {
      tool_name: "Read",
      tool_use_id: "tool-2",
      tool_input: { file_path: "README.md" },
    });

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Working",
    );
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a reply that ends on the session shown leaves it idle", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);

    await typeHook(page, "Stop");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(headerGlyph(page)).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a reply that ends while the session is not shown is Unread and makes the task bold, until the session is opened", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);

    await endReplyUnseen(page);
    await showTaskView(page, TITLE);
    await comeBackToTheApp(page);

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();

    await sessionRow(page, TITLE).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("the first batch of statuses tells the host nothing when the page shows no session, even when it comes late", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app, {
        slow: { "session.watchStatuses": FIRST_BATCH_LATE_MS },
      });
      await expect(page).toHaveURL(TASK_VIEW);
      await expect
        .poll(async () =>
          (await hostCalls(page)).some(
            ({ procedure, answeredAt }) =>
              procedure === "session.watchStatuses" && answeredAt !== null,
          ),
        )
        .toBe(true);
      await page.waitForTimeout(AFTER_FIRST_BATCH_MS);

      expect(
        (await hostCalls(page)).filter(
          ({ procedure }) => procedure === "session.view",
        ),
      ).toEqual([]);
    },
    { seed: mockupTasks(3) },
  );
});

test("a reply that ends while Settings is open is Unread back in the app, since Settings shows no session", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);
    await page.keyboard.type(
      `hook-later ${String(REPLY_ENDS_IN_SETTINGS_MS)} Stop`,
    );
    await page.keyboard.press("Enter");

    await openOrganization(app, page);
    expect(hookedLater(fakeClaudeState(), "Stop")).toBe(false);
    await expect.poll(() => hookedLater(fakeClaudeState(), "Stop")).toBe(true);
    await leaveTheApp(page);
    await page.getByRole("link", { name: "Back to app" }).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
  });
});

test("a claude that crashes shows Failed, makes the task bold, says so in the bar and offers Retry, which leaves the session idle", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);

    await typeCrash(page);

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Failed",
    );
    await expect(headerGlyph(page)).toHaveAccessibleName("Failed");
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
      "Claude Code stopped with an error, so this session is off. Its conversation is kept.",
    );
    await expect(
      page.getByRole("link", { name: "Start new conversation" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Retry", exact: true }).click();

    await expectTerminalText(page, "fake claude");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a reply whose end carries an 8 MiB body still ends", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);

    await typeBigHook(page, { event: "Stop", bytes: EIGHT_MIB });

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
  });
});

test("an Unread session is still Unread after a relaunch of the app", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await startSession(app, page);
        await endReplyUnseen(page);
        await showTaskView(page, TITLE);
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(taskNeedsYou(page, TITLE)).toBeVisible();
        await showTaskView(page, TITLE);

        await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
          "Unread",
        );
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("U on the selected session row marks it Unread and makes its task bold", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await selectTheSessionRow(page);
    const url = page.url();

    await page.keyboard.press("u");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
    await expect(sessionRow(page, TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(page.url()).toBe(url);
  });
});

test("a task's menu and U on a task row mark nothing Unread, only a session row does", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await showTaskView(page, TITLE);

    await taskRow(page, TITLE).click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(markUnreadItem(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await taskRow(page, TITLE).click();
    await expect(taskRow(page, TITLE)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("u");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("the session on screen stays Unread once marked, when the window loses the focus and gets it back, until it is left and opened again", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);

    await sessionRow(page, TITLE).click({ button: "right" });
    await markUnreadItem(page).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(headerGlyph(page)).toHaveAccessibleName("Unread");

    await leaveTheApp(page);
    await comeBackToTheApp(page);
    await sessionTerminal(page).locator(".xterm").click();
    await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await askPermission(page);
    await typeHook(page, "PostToolUse", { ...BASH, tool_use_id: "tool-1" });

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(headerGlyph(page)).toHaveAccessibleName("Unread");
    await typeHook(page, "Stop");

    await showTaskView(page, TITLE);
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await sessionRow(page, TITLE).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("the session on screen marked Unread is read again when its row is clicked, or Entered", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);

    await sessionRow(page, TITLE).click({ button: "right" });
    await markUnreadItem(page).click();
    await expect(headerGlyph(page)).toHaveAccessibleName("Unread");
    await sessionRow(page, TITLE).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);

    await selectTheSessionRow(page);
    await page.keyboard.press("u");
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await page.keyboard.press("Enter");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
  });
});

test("U on the selected row of a Working session marks it Unread", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);
    await selectTheSessionRow(page);

    await page.keyboard.press("u");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
  });
});

test("a U typed in the terminal goes to Claude and marks nothing", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);

    await page.keyboard.press("u");
    await page.keyboard.press("Enter");
    await typeHook(page, "SessionEnd");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a Working session marked Unread shows Unread while it works and after its reply ends on screen, until it is opened again", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await startSession(app, page);
    await startWorking(page);

    await sessionRow(page, TITLE).click({ button: "right" });
    await expect(markUnreadItem(page)).toBeEnabled();
    await markUnreadItem(page).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await expect(headerGlyph(page)).toHaveAccessibleName("Unread");
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();

    await sessionTerminal(page).locator(".xterm").click();
    await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
    await typeHook(page, "Stop");

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await sessionRow(page, TITLE).click({ button: "right" });
    await expect(markUnreadItem(page)).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    await showTaskView(page, TITLE);
    await expect(glyphOf(sessionRow(page, TITLE))).toHaveAccessibleName(
      "Unread",
    );
    await sessionRow(page, TITLE).click();

    await expect(glyphOf(sessionRow(page, TITLE))).toHaveCount(0);
    await expect(taskNeedsYou(page, TITLE)).toHaveCount(0);
  });
});

test("a session marked Unread is still Unread after a relaunch of the app", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await startSession(app, page);
        await markUnreadFromTheSessionMenu(page);
        await expect(taskNeedsYou(page, TITLE)).toBeVisible();
      },
      { home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(taskNeedsYou(page, TITLE)).toBeVisible();
      },
      { home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});
