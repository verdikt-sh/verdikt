import { mkdirSync, realpathSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { SHORTCUTS, type ShortcutId } from "@repo/sdk/electron-bridge";

import {
  cleanCreatedTasks,
  createTask,
  openTaskShell,
} from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import {
  type FakeOpen,
  installFakeOpen,
  putFirst,
  terminalPathOf,
} from "./fake-open.js";
import {
  chord,
  countPageKeys,
  heldShortcut,
  type KeyEvent,
  pageKeys,
  sendKeys,
  shortcut,
} from "./key-events.js";
import { LINUX_TAG, MACOS_TAG, withApp } from "./launch-app.js";
import { mockupTaskId, mockupTasks } from "./mockup-tasks.js";
import { flowOption, heading, prompt } from "./new-task-screen.js";
import type { ScriptRepo } from "./script-tasks.js";
import { sessionRow } from "./session-screen.js";
import {
  glyphOf,
  showTaskView,
  startHookedSession,
} from "./session-status-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

type Side = "sidebar" | "right-panel";

const REPEATS = 5;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  cleanCreatedTasks();
  for (const made of scratch.splice(0)) made.remove();
});

function typed(text: string): KeyEvent[] {
  return [...text].flatMap((keyCode) => [
    { type: "keyDown", keyCode, modifiers: [] },
    { type: "char", keyCode, modifiers: [] },
    { type: "keyUp", keyCode, modifiers: [] },
  ]);
}

const ENTER: KeyEvent[] = [
  { type: "keyDown", keyCode: "Enter", modifiers: [] },
  { type: "char", keyCode: "\r", modifiers: [] },
  { type: "keyUp", keyCode: "Enter", modifiers: [] },
];

function width(page: Page, side: Side): Promise<number> {
  return page.evaluate(
    (id) =>
      Math.round(
        document.getElementById(id)?.getBoundingClientRect().width ?? -1,
      ),
    side,
  );
}

async function expectWidth(page: Page, side: Side, expected: number) {
  await expect.poll(() => width(page, side)).toBe(expected);
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  return page;
}

function fakeShell(): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(
    installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
    "echo",
  );
}

test("⌘B and ⌥⌘B hide each panel and show it back at its width", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await createTask(app, page, "Toggle the panels");
    await expectWidth(page, "sidebar", 260);

    await sendKeys(app, shortcut("toggle-sidebar"));
    await expectWidth(page, "sidebar", 0);
    await sendKeys(app, shortcut("toggle-sidebar"));
    await expectWidth(page, "sidebar", 260);

    await sendKeys(app, shortcut("toggle-right-panel"));
    await expectWidth(page, "right-panel", 0);
    await expectWidth(page, "sidebar", 260);
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expectWidth(page, "right-panel", 300);
  });
});

test("a held ⌘B hides the sidebar once, however long it repeats", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await countPageKeys(page);

    await sendKeys(app, heldShortcut("toggle-sidebar", REPEATS));

    await expectWidth(page, "sidebar", 0);
    await page.waitForTimeout(300);
    expect(await width(page, "sidebar")).toBe(0);
    expect(await pageKeys(page)).not.toContainEqual(
      expect.stringContaining("KeyB"),
    );
  });
});

test("⌘B still works while the terminal has focus, and the terminal never sees it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      await openTaskShell(app, page);
      await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
      await countPageKeys(page);

      await sendKeys(app, shortcut("toggle-sidebar"));
      await expectWidth(page, "sidebar", 0);
      await sendKeys(app, [...typed("plain"), ...ENTER]);

      await expectTerminalText(page, "echo:plain");
      await expect(terminalScreen(page)).not.toContainText("echo:bplain");
      await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
      const keys = await pageKeys(page);
      expect(keys).not.toContainEqual(expect.stringContaining("KeyB"));
    },
    { env: fakeShell() },
  );
});

test("⌘N opens New task while the terminal has focus, and the terminal never sees it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      await openTaskShell(app, page);
      await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
      await countPageKeys(page);

      await sendKeys(app, shortcut("new-task"));

      await expect(
        page.getByRole("heading", { name: "What are we working on?" }),
      ).toBeVisible();
      expect(await pageKeys(page)).not.toContainEqual(
        expect.stringContaining("KeyN"),
      );
    },
    { env: fakeShell() },
  );
});

test("the tooltip of a panel button shows its shortcut", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);

    await page.getByRole("button", { name: "Hide sidebar" }).hover();

    const keys =
      process.platform === "darwin" ? ["⌘", "B"] : ["Ctrl", "Shift", "B"];
    const tooltip = page.getByRole("tooltip");
    await expect(tooltip).toHaveText(`Hide sidebar${keys.join("")}`);
    await expect(
      page.locator("[data-slot=tooltip-content] kbd[data-slot=kbd]"),
    ).toHaveText(keys);
  });
});

const APP_URL = "verdikt-app://app/";
const MOCKUP_TASKS = mockupTasks(5);

function mockupTask(index: number): string {
  return `${APP_URL}tasks/${mockupTaskId(index)}`;
}

function fakeOpen(): FakeOpen {
  return installFakeOpen(test.info().outputPath("fake-open"));
}

function realpathOf(path: string | undefined): string {
  return path === undefined ? "" : realpathSync(path);
}

async function openTaskView(page: Page, taskId: string): Promise<void> {
  await page.goto(`${APP_URL}tasks/${taskId}`);
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Open in" }),
  ).toBeVisible();
}

test("⌘O opens the shown task in the first item of Open in and ⇧⌘O in Finder, once per press, and nothing outside a task", async () => {
  const fake = fakeOpen();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const { taskId, worktree } = await createTask(app, page, "Open me");
      await putFirst(page, "Terminal");
      await openTaskView(page, taskId);
      await countPageKeys(page);

      await sendKeys(app, shortcut("open-in-editor"));
      await expect.poll(() => fake.calls().length).toBe(1);
      const [terminal] = fake.calls();
      expect(realpathOf(terminalPathOf(terminal))).toBe(realpathSync(worktree));

      await sendKeys(app, shortcut("open-in-finder"));
      await expect.poll(() => fake.calls().length).toBe(2);
      const finder = fake.calls()[1] ?? [];
      expect(finder).toHaveLength(1);
      expect(realpathOf(finder[0])).toBe(realpathSync(worktree));

      await sendKeys(app, heldShortcut("open-in-editor", REPEATS));
      await expect.poll(() => fake.calls().length).toBe(3);
      await page.waitForTimeout(300);
      expect(fake.calls()).toHaveLength(3);
      expect(await pageKeys(page)).not.toContainEqual(
        expect.stringContaining("KeyO"),
      );

      await sendKeys(app, shortcut("new-task"));
      await expect(
        page.getByRole("heading", { name: "What are we working on?" }),
      ).toBeVisible();
      await sendKeys(app, shortcut("open-in-editor"));
      await sendKeys(app, shortcut("open-in-finder"));
      await page.waitForTimeout(300);
      expect(fake.calls()).toHaveLength(3);
    },
    { env: fake.env },
  );
});

test("with the terminal focused, ⌘O, ⌘, and ⌘[ act as anywhere else, and the terminal never sees them", async () => {
  const fake = fakeOpen();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const { taskId } = await openTaskShell(app, page);
      const work = new RegExp(`/tasks/${taskId}/work$`, "u");
      const terminal = page.locator(".xterm-helper-textarea");
      await expect(terminal).toBeFocused();
      await countPageKeys(page);

      await sendKeys(app, shortcut("open-in-editor"));
      await expect.poll(() => fake.calls().length).toBe(1);
      await sendKeys(app, [...typed("plain"), ...ENTER]);
      await expectTerminalText(page, "echo:plain");
      await expect(terminalScreen(page)).not.toContainText("echo:oplain");
      await expect(terminal).toBeFocused();

      await sendKeys(app, shortcut("settings"));
      await expect(page).toHaveURL(/\/settings\//u);
      await sendKeys(app, shortcut("back"));
      await expect(page).toHaveURL(work);
      expect(await pageKeys(page)).not.toEqual(
        expect.arrayContaining([
          expect.stringMatching(/KeyO|Comma|BracketLeft/u),
        ]),
      );
    },
    { env: { ...fake.env, ...fakeShell() } },
  );
});

test("⌘1 to ⌘9 go to the task at that place in the sidebar, pinned ones first, and ⌘[ and ⌘] go back and forward", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(mockupTask(0));

      await sendKeys(app, shortcut("go-to-task", 1));
      await expect(page).toHaveURL(mockupTask(2));

      await sendKeys(app, shortcut("go-to-task", 8));
      await page.waitForTimeout(300);
      await expect(page).toHaveURL(mockupTask(2));

      await sendKeys(app, shortcut("go-to-task", 2));
      await expect(page).toHaveURL(mockupTask(1));

      await sendKeys(app, shortcut("back"));
      await expect(page).toHaveURL(mockupTask(2));
      await sendKeys(app, shortcut("forward"));
      await expect(page).toHaveURL(mockupTask(1));

      await sendKeys(app, shortcut("settings"));
      await expect(page).toHaveURL(/settings\//u);
      await sendKeys(app, shortcut("go-to-task", 0));
      await expect(page).toHaveURL(mockupTask(0));
    },
    { seed: MOCKUP_TASKS },
  );
});

test("Back and Forward follow the places visited, and a new place drops what was ahead", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(mockupTask(0));
      const back = page.getByRole("button", { name: "Back", exact: true });
      const forward = page.getByRole("button", {
        name: "Forward",
        exact: true,
      });
      await expect(back).toBeDisabled();
      await expect(forward).toBeDisabled();

      await sendKeys(app, shortcut("go-to-task", 1));
      await expect(page).toHaveURL(mockupTask(2));
      await expect(forward).toBeDisabled();
      await back.click();
      await expect(page).toHaveURL(mockupTask(0));
      await expect(back).toBeDisabled();
      await forward.click();
      await expect(page).toHaveURL(mockupTask(2));
      await expect(forward).toBeDisabled();

      await sendKeys(app, shortcut("settings"));
      await expect(page).toHaveURL(/settings\//u);
      await back.click();
      await expect(page).toHaveURL(mockupTask(2));
      await expect(forward).toBeEnabled();
      await page.reload();
      await expect(forward).toBeEnabled();
      await sendKeys(app, shortcut("go-to-task", 2));
      await expect(page).toHaveURL(mockupTask(1));
      await expect(forward).toBeDisabled();

      await sendKeys(app, shortcut("toggle-sidebar"));
      await expectWidth(page, "sidebar", 0);
      await expect(back).toHaveCount(1);
      await back.click();
      await expect(page).toHaveURL(mockupTask(2));
    },
    { seed: MOCKUP_TASKS },
  );
});

test(
  "⌃- and ⌃⇧- go back and forward, and stay with the terminal that has the focus",
  { tag: MACOS_TAG },
  async () => {
    test.skip(process.platform !== "darwin", "Linux has no such chord");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app);
        const { taskId } = await openTaskShell(app, page);
        const work = new RegExp(`/tasks/${taskId}/work$`, "u");
        await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
        await countPageKeys(page);

        await sendKeys(app, [
          ...shortcut("back", 1),
          ...shortcut("forward", 1),
        ]);
        await sendKeys(app, [...typed("plain"), ...ENTER]);
        await expectTerminalText(page, "echo:");
        await expect(page).toHaveURL(work);
        expect(await pageKeys(page)).toEqual(
          expect.arrayContaining(["keydown:ctrl+Minus"]),
        );

        await sendKeys(app, shortcut("settings"));
        await expect(page).toHaveURL(SETTINGS_PAGE);
        await sendKeys(app, shortcut("back", 1));
        await expect(page).toHaveURL(work);
        await page.getByRole("button", { name: "Hide sidebar" }).focus();
        await sendKeys(app, shortcut("forward", 1));
        await expect(page).toHaveURL(SETTINGS_PAGE);
      },
      { env: fakeShell() },
    );
  },
);

test("⌘1 to ⌘9 bring a task back on the session it was last on", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(mockupTask(0));
      await sendKeys(app, shortcut("go-to-task", 2));
      await expect(page).toHaveURL(mockupTask(1));
      await page
        .getByRole("region", { name: "Sessions" })
        .locator('a[href*="/sessions/"]')
        .first()
        .click();
      await expect(page).toHaveURL(/\/sessions\/[^/]+$/u);
      const session = page.url();

      await sendKeys(app, shortcut("go-to-task", 1));
      await expect(page).toHaveURL(mockupTask(2));
      await sendKeys(app, shortcut("go-to-task", 2));
      await expect(page).toHaveURL(session);
    },
    { seed: MOCKUP_TASKS },
  );
});

const ACTED_ON_IN_THE_READER = [
  "find",
  "copy-contents",
  "copy-path",
  "close-tab",
  "show-file-full-page",
  "open-file",
  "reopen-tab",
  "next-tab",
  "previous-tab",
  "go-to-tab",
  "switch-view",
] as const satisfies readonly ShortcutId[];

const ACTED_ON_IN_THE_TERMINAL = [
  "copy-in-terminal",
  "paste-in-terminal",
] as const satisfies readonly ShortcutId[];

const ACTED_ON_IN_A_FLOW_RUN = [
  "next-flow-step",
  "toggle-flow-graph",
] as const satisfies readonly ShortcutId[];

type WithTarget = Exclude<
  ShortcutId,
  | (typeof ACTED_ON_IN_THE_READER)[number]
  | (typeof ACTED_ON_IN_THE_TERMINAL)[number]
  | (typeof ACTED_ON_IN_A_FLOW_RUN)[number]
>;

type Scene = {
  app: ElectronApplication;
  page: Page;
  fake: FakeOpen;
  taskId: string;
};

const HOOKED_TITLE = "Every shortcut acts";
const SETTINGS_PAGE = /\/settings\/[a-z-]+$/u;
const ESCAPE: KeyEvent[] = chord("Escape", []);
const CONFIRM: KeyEvent[] = shortcut("confirm");

function hasTarget(id: ShortcutId): id is WithTarget {
  return [
    ...ACTED_ON_IN_THE_READER,
    ...ACTED_ON_IN_THE_TERMINAL,
    ...ACTED_ON_IN_A_FLOW_RUN,
  ].every((without) => without !== id);
}

function taskViewOf({ taskId }: Scene): string {
  return `${APP_URL}tasks/${taskId}`;
}

async function onTaskView(scene: Scene): Promise<void> {
  await openTaskView(scene.page, scene.taskId);
}

async function backAndForthFromSettings(scene: Scene): Promise<void> {
  const { app, page } = scene;
  await onTaskView(scene);
  await sendKeys(app, shortcut("settings"));
  await expect(page).toHaveURL(SETTINGS_PAGE);
  await sendKeys(app, shortcut("back"));
  await expect(page).toHaveURL(taskViewOf(scene));
}

const ACTIONS: Record<WithTarget, (scene: Scene) => Promise<void>> = {
  "command-menu": async (scene) => {
    const { app, page } = scene;
    await onTaskView(scene);
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await sendKeys(app, shortcut("command-menu"));
    await expect(menu).toBeVisible();
    await sendKeys(app, shortcut("command-menu"));
    await expect(menu).toBeHidden();
  },
  "new-task": async (scene) => {
    await onTaskView(scene);
    await sendKeys(scene.app, shortcut("new-task"));
    await expect(heading(scene.page)).toBeVisible();
  },
  "toggle-sidebar": async (scene) => {
    const { app, page } = scene;
    await onTaskView(scene);
    await sendKeys(app, shortcut("toggle-sidebar"));
    await expectWidth(page, "sidebar", 0);
    await sendKeys(app, shortcut("toggle-sidebar"));
    await expectWidth(page, "sidebar", 260);
  },
  "toggle-right-panel": async ({ app, page, taskId }) => {
    await page.goto(`${APP_URL}tasks/${taskId}/work`);
    await expectWidth(page, "right-panel", 300);
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expectWidth(page, "right-panel", 0);
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expectWidth(page, "right-panel", 300);
  },
  "open-in-editor": async (scene) => {
    const { app, fake } = scene;
    await onTaskView(scene);
    const before = fake.calls().length;
    await sendKeys(app, shortcut("open-in-editor"));
    await expect.poll(() => fake.calls().length).toBe(before + 1);
  },
  "open-in-finder": async (scene) => {
    const { app, fake } = scene;
    await onTaskView(scene);
    const before = fake.calls().length;
    await sendKeys(app, shortcut("open-in-finder"));
    await expect.poll(() => fake.calls().length).toBe(before + 1);
    expect(fake.calls().at(-1)).toHaveLength(1);
  },
  settings: async (scene) => {
    await onTaskView(scene);
    await sendKeys(scene.app, shortcut("settings"));
    await expect(scene.page).toHaveURL(SETTINGS_PAGE);
  },
  "go-to-task": async (scene) => {
    const { app, page } = scene;
    await page.goto(`${APP_URL}settings/general`);
    await sendKeys(app, shortcut("go-to-task", 0));
    await expect(page).toHaveURL(taskViewOf(scene));
  },
  back: backAndForthFromSettings,
  forward: async (scene) => {
    await backAndForthFromSettings(scene);
    await sendKeys(scene.app, shortcut("forward"));
    await expect(scene.page).toHaveURL(SETTINGS_PAGE);
  },
  close: async ({ app, page }) => {
    await page.goto(`${APP_URL}new-task?flow=none`);
    await expect(prompt(page)).toBeFocused();
    await sendKeys(app, ESCAPE);
    await expect(flowOption(page, "No flow")).toBeVisible();
  },
  confirm: async ({ app, page }) => {
    await page.goto(`${APP_URL}settings/open-in`);
    await page.getByRole("button", { name: "Add a custom command" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Lazygit");
    await page.getByLabel("Command", { exact: true }).fill("lazygit -p {path}");
    await sendKeys(app, CONFIRM);
    await expect(
      page
        .getByRole("list", { name: "Open in" })
        .getByRole("listitem")
        .filter({ hasText: "Lazygit" }),
    ).toBeVisible();
  },
  "mark-unread": async (scene) => {
    const { app, page } = scene;
    await onTaskView(scene);
    await showTaskView(page, HOOKED_TITLE);
    await page.keyboard.press("ArrowDown");
    await expect(sessionRow(page, HOOKED_TITLE)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await sendKeys(app, typed("u"));
    await expect(glyphOf(sessionRow(page, HOOKED_TITLE))).toHaveAccessibleName(
      "Unread",
    );
  },
};

test("every shortcut outside the reader does its action", async () => {
  expect(SHORTCUTS.map(({ id }) => id).filter((id) => !hasTarget(id))).toEqual([
    "find",
    "open-file",
    "close-tab",
    "reopen-tab",
    "next-tab",
    "previous-tab",
    "go-to-tab",
    "show-file-full-page",
    "switch-view",
    "copy-contents",
    "copy-path",
    "next-flow-step",
    "toggle-flow-graph",
    "copy-in-terminal",
    "paste-in-terminal",
  ]);
  const fake = fakeOpen();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      scratch.push(await startHookedSession(app, page, HOOKED_TITLE));
      const taskId = /\/tasks\/([0-9a-f-]{36})/u.exec(page.url())?.[1] ?? "";
      expect(taskId).not.toBe("");
      await putFirst(page, "Terminal");
      const scene: Scene = { app, page, fake, taskId };

      for (const { id } of SHORTCUTS) {
        if (hasTarget(id)) {
          await test.step(id, () => ACTIONS[id](scene));
        }
      }
    },
    { env: fake.env },
  );
});

test("⌘↵ with the terminal focused reaches the shell as Enter and confirms nothing in the page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const { taskId } = await openTaskShell(app, page);
      const work = new RegExp(`/tasks/${taskId}/work$`, "u");
      const terminal = page.locator(".xterm-helper-textarea");
      await expect(terminal).toBeFocused();
      await countPageKeys(page);

      await sendKeys(app, [...typed("plain"), ...CONFIRM]);

      await expectTerminalText(page, "echo:plain");
      expect(await pageKeys(page)).toContainEqual(
        process.platform === "darwin"
          ? "keydown:meta+Enter"
          : "keydown:ctrl+Enter",
      );
      await page.waitForTimeout(300);
      await expect(page).toHaveURL(work);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(terminal).toBeFocused();
    },
    { env: fakeShell() },
  );
});

test("with the terminal focused, ⌘W and ⇧⌘↵ do nothing and send the shell nothing, while ⌘F finds in the terminal", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const { taskId } = await openTaskShell(app, page);
      const work = new RegExp(`/tasks/${taskId}/work$`, "u");
      const terminal = page.locator(".xterm-helper-textarea");
      await expect(terminal).toBeFocused();
      await countPageKeys(page);

      await sendKeys(app, [
        ...shortcut("close-tab"),
        ...typed("full"),
        ...shortcut("show-file-full-page"),
      ]);
      await page.waitForTimeout(300);
      await expect(terminalScreen(page)).not.toContainText("echo:");
      await sendKeys(app, ENTER);
      await expectTerminalText(page, "echo:full");
      await expect(terminalScreen(page)).not.toContainText("echo:wfull");
      expect(await pageKeys(page)).not.toEqual(
        expect.arrayContaining([
          expect.stringMatching(/(meta|ctrl)\+(KeyW|Enter)/u),
        ]),
      );
      expect(app.windows()).toHaveLength(1);
      await expect(page).toHaveURL(work);
      await expect(terminal).toBeFocused();

      await sendKeys(app, shortcut("find"));
      const find = page.getByRole("textbox", { name: "Find in terminal" });
      await expect(find).toBeFocused();
      await page.keyboard.type("echo:full");
      await expect(page.getByRole("search")).toContainText("1 of 1");
      await page.keyboard.press("Escape");
      await expect(find).toHaveCount(0);
      await expect(terminal).toBeFocused();
      await expect(page).toHaveURL(work);
    },
    { env: fakeShell() },
  );
});

test(
  "on Linux, Ctrl+Shift+V pastes into the terminal and Ctrl+Shift+C copies its selection, sending the shell neither key",
  { tag: LINUX_TAG },
  async () => {
    test.skip(
      process.platform !== "linux",
      "macOS copies and pastes through its Edit menu",
    );
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app);
        await openTaskShell(app, page);
        await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
        await app.evaluate(({ clipboard }) => clipboard.writeText("pasted"));

        await sendKeys(app, [...shortcut("paste-in-terminal"), ...ENTER]);
        await expectTerminalText(page, "echo:pasted");

        const screen = page.locator(".xterm-screen");
        const box = await screen.boundingBox();
        const rows = await terminalScreen(page).locator("> div").all();
        const texts = await Promise.all(rows.map((row) => row.textContent()));
        const line = texts.findIndex((text) => text?.startsWith("echo:pasted"));
        expect(box).not.toBeNull();
        expect(line).toBeGreaterThanOrEqual(0);
        const rowHeight = (box?.height ?? 0) / rows.length;
        await page.mouse.dblclick(
          (box?.x ?? 0) + 4,
          (box?.y ?? 0) + rowHeight * (line + 0.5),
        );
        await app.evaluate(({ clipboard }) => {
          clipboard.clear();
        });
        await sendKeys(app, shortcut("copy-in-terminal"));

        await expect
          .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
          .toBe("echo:pasted");
        await page.keyboard.type("alive");
        await sendKeys(app, ENTER);
        await expectTerminalText(page, "echo:alive");
      },
      { env: fakeShell() },
    );
  },
);
