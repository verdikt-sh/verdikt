import { existsSync, mkdirSync, readFileSync } from "node:fs";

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
  createTask,
  openTaskShell,
} from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import { installFakeOpen, putFirst, terminalPathOf } from "./fake-open.js";
import { type KeyEvent, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import { heading } from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import { taskShell } from "./script-tasks.js";

const COMMAND_K: KeyEvent[] = shortcut("command-menu");

const ESCAPE: KeyEvent[] = [
  { type: "keyDown", keyCode: "Escape", modifiers: [] },
  { type: "keyUp", keyCode: "Escape", modifiers: [] },
];

const RATE_LIMITING = "Rate limiting on the public API";

const MANY_TASKS = mockupTasks(5000);

const ONLY_THE_ARCHIVED_BENCHMARK = "benchmark against";

const ACT_ON_ME = "Act on me from the menu";

const APP_URL = "verdikt-app://app/";

const COPY_BRANCH = "Copy branch name";

const ENTER: KeyEvent[] = [
  { type: "keyDown", keyCode: "Enter", modifiers: [] },
  { type: "char", keyCode: "\r", modifiers: [] },
  { type: "keyUp", keyCode: "Enter", modifiers: [] },
];

test.afterEach(() => {
  cleanCreatedTasks();
});

function sendKeys(app: ElectronApplication, events: KeyEvent[]) {
  return app.evaluate(({ BrowserWindow }, sent) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    for (const event of sent) {
      contents?.sendInputEvent(event);
    }
  }, events);
}

function typed(text: string): KeyEvent[] {
  return [...text].flatMap((char) => {
    const keyCode = char === " " ? "Space" : char;
    return [
      { type: "keyDown", keyCode, modifiers: [] },
      { type: "char", keyCode: char, modifiers: [] },
      { type: "keyUp", keyCode, modifiers: [] },
    ];
  });
}

function fakeShell(): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(
    installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
    "echo",
  );
}

function commandMenu(page: Page): Locator {
  return page.getByRole("dialog", { name: "Command menu" });
}

function terminalField(page: Page): Locator {
  return page.locator(".xterm-helper-textarea");
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function choose(
  app: ElectronApplication,
  page: Page,
  query: string,
): Promise<Locator> {
  await sendKeys(app, COMMAND_K);
  await expect(commandMenu(page)).toBeVisible();
  await expect(page.getByRole("combobox")).toBeFocused();
  await sendKeys(app, typed(query));
  await expect(page.getByRole("combobox")).toHaveValue(query);
  const first = commandMenu(page).getByRole("option").first();
  await expect(first).toHaveAttribute("aria-selected", "true");
  return first;
}

test("⌘K from the terminal finds a task by a name with one typo, and Enter opens it on the session it was last on", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const { taskId, sessionId } = await createTask(app, page, RATE_LIMITING);
      await openTaskShell(app, page);
      await expect(
        taskShell(page).locator(".xterm-helper-textarea"),
      ).toBeFocused();

      await sendKeys(app, COMMAND_K);
      await expect(commandMenu(page)).toBeVisible();
      await sendKeys(app, typed("rate limt"));
      await expect(page.getByRole("combobox")).toHaveValue("rate limt");
      const first = commandMenu(page).getByRole("option").first();
      await expect(first).toContainText(RATE_LIMITING);
      await expect(first).toHaveAttribute("aria-selected", "true");

      await sendKeys(app, ENTER);
      await expect(commandMenu(page)).toBeHidden();
      await expect(page).toHaveURL(
        new RegExp(`/tasks/${taskId}/sessions/${sessionId}$`, "u"),
      );
    },
    { env: fakeShell() },
  );
});

test("⌘K, then a query and Enter sent at once, opens the task the query finds without waiting for the list", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(
        page.getByRole("heading", { level: 1, name: RATE_LIMITING }),
      ).toBeVisible();

      await sendKeys(app, COMMAND_K);
      await expect(page.getByRole("combobox")).toBeFocused();
      await sendKeys(app, [...typed("postgres 17"), ...ENTER]);

      await expect(
        page.getByRole("heading", {
          level: 1,
          name: /^Postgres 17 upgrade plan/u,
        }),
      ).toBeVisible();
      await expect(commandMenu(page)).toBeHidden();
    },
    { seed: MANY_TASKS },
  );
});

test("⌘K and a query sent at once put the whole query in the field, in order", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(
        page.getByRole("heading", { level: 1, name: RATE_LIMITING }),
      ).toBeVisible();

      await sendKeys(app, [...COMMAND_K, ...typed("postgres 17")]);

      await expect(page.getByRole("combobox")).toHaveValue("postgres 17");
      await expect(page.getByRole("combobox")).toBeFocused();
    },
    { seed: mockupTasks(60) },
  );
});

test("Esc, ⌘K again and a query sent at once put the whole query in the field of the menu opened again", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(
        page.getByRole("heading", { level: 1, name: RATE_LIMITING }),
      ).toBeVisible();
      const field = commandMenu(page).getByRole("combobox");
      await sendKeys(app, COMMAND_K);
      await expect(field).toBeFocused();

      await sendKeys(app, [...ESCAPE, ...COMMAND_K, ...typed("postgres 17")]);

      await expect(field).toHaveValue("postgres 17");
      await expect(field).toBeFocused();
    },
    { seed: mockupTasks(60) },
  );
});

test("⌘K on a session runs the actions of its task: Open in, Copy branch name, Rename, New session and Turn off", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const { taskId, sessionId } = await createTask(app, page, ACT_ON_ME);
      await putFirst(page, "Terminal");
      const sessionUrl = `${APP_URL}tasks/${taskId}/sessions/${sessionId}`;
      await page.goto(sessionUrl);
      await expect(terminalField(page)).toBeFocused();

      const openIn = await choose(app, page, "open in term");
      await expect(openIn).toHaveText(/^Open in Terminal/u);
      await sendKeys(app, ENTER);
      await expect(commandMenu(page)).toBeHidden();
      await expect.poll(() => fake.calls().length).toBe(1);
      expect(terminalPathOf(fake.calls()[0])).not.toBe("");
      await expect(terminalField(page)).toBeFocused();

      const copy = await choose(app, page, "copy brnch");
      const branch = (await copy.textContent())?.replace(COPY_BRANCH, "");
      expect(branch).toBeTruthy();
      await sendKeys(app, ENTER);
      await expect(toast(page, "Branch name copied")).toBeVisible();
      await expect
        .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
        .toBe(branch);
      await expect(terminalField(page)).toBeFocused();

      await choose(app, page, "rename");
      await sendKeys(app, ENTER);
      await expect(page).toHaveURL(`${APP_URL}tasks/${taskId}`);
      await expect(
        page.getByRole("textbox", { name: "Task title" }),
      ).toBeFocused();
      await sendKeys(app, ESCAPE);
      await expect(
        page.getByRole("heading", { level: 1, name: ACT_ON_ME }),
      ).toBeVisible();

      await choose(app, page, "new session");
      await sendKeys(app, ENTER);
      await expect(page).toHaveURL(`${APP_URL}tasks/${taskId}/new-session`);

      await page.goto(sessionUrl);
      await expect(terminalField(page)).toBeFocused();
      await choose(app, page, "turn off");
      await sendKeys(app, ENTER);
      await expect(
        toast(page, "Task turned off. Worktree and branch are kept."),
      ).toBeVisible();
    },
    { env: { ...fake.env, ...fakeShell() } },
  );
});

test("⌘K copies the diagnostics, found by report too, and gives the focus back to the terminal", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const { taskId, sessionId } = await createTask(app, page, ACT_ON_ME);
      await page.goto(`${APP_URL}tasks/${taskId}/sessions/${sessionId}`);
      await expect(terminalField(page)).toBeFocused();

      await choose(app, page, "report a prob");
      await expect(
        commandMenu(page).getByRole("option", { name: "Copy diagnostics" }),
      ).toBeVisible();
      await expect(
        commandMenu(page).getByRole("option", {
          name: "Report a problem with this session…",
        }),
      ).toBeVisible();
      await sendKeys(app, ENTER);
      const box = page.getByRole("textbox", { name: "What happened?" });
      await expect(box).toBeFocused();
      await sendKeys(app, ESCAPE);
      await expect(box).toBeHidden();
      await expect(terminalField(page)).toBeFocused();

      const copy = await choose(app, page, "copy diag");
      await expect(
        copy.getByText("Copy diagnostics", { exact: true }),
      ).toBeVisible();
      await sendKeys(app, ENTER);
      await expect(toast(page, "Diagnostics copied")).toBeVisible();
      await expect(terminalField(page)).toBeFocused();
      const text = await app.evaluate(({ clipboard }) => clipboard.readText());
      expect(text).toMatch(/ command report:copy-diagnostics\n/u);
      expect(text).not.toContain(ACT_ON_ME);
    },
    { env: fakeShell() },
  );
});

test("⌘K copies the path of the document on screen, and offers no link in solo", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const { taskFolder } = await createTask(app, page, ACT_ON_ME);
      writeTaskDocument(taskFolder, "plan.md", "# Plan\n\nMine.\n");
      await openDocument(page, "plan.md");

      await choose(app, page, "copy");
      const copies = commandMenu(page).getByRole("group", {
        name: "plan.md",
      });
      await expect(copies.getByRole("option")).toHaveText(["Copy path"]);
      await expect(
        commandMenu(page).getByRole("option", { name: /Copy link/u }),
      ).toHaveCount(0);
      await copies.getByRole("option", { name: "Copy path" }).click();
      await expect(commandMenu(page)).toBeHidden();
      await expect(toast(page, "Path copied")).toBeVisible();
      const copied = await app.evaluate(({ clipboard }) =>
        clipboard.readText(),
      );
      expect(copied.endsWith("/plan.md")).toBe(true);
      expect(existsSync(copied)).toBe(true);
      expect(readFileSync(copied, "utf8")).toBe("# Plan\n\nMine.\n");
    },
    { env: fakeShell() },
  );
});

test("⌘K goes to the Archived page, and finds an archived session, greyed out, that opens the page searched on its name", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
      await expect(
        page.getByRole("heading", { level: 1, name: RATE_LIMITING }),
      ).toBeVisible();

      await sendKeys(app, COMMAND_K);
      const goTo = commandMenu(page).getByRole("group", { name: "Go to" });
      await expect(goTo.getByRole("option")).toHaveText([
        "Archived",
        /^Settings/u,
        "Flows",
        "Tools",
        "Automations",
        "Insights",
      ]);
      await expect(
        commandMenu(page).getByRole("group", { name: "Archived" }),
      ).toHaveCount(0);

      await sendKeys(app, typed(ONLY_THE_ARCHIVED_BENCHMARK));
      const archived = commandMenu(page).getByRole("group", {
        name: "Archived",
      });
      const row = archived.getByRole("option").first();
      await expect(row).toContainText("Benchmark against staging");
      await expect(row).toContainText(RATE_LIMITING);
      await expect(row).toContainText("Archived");
      await expect(row).toHaveAttribute("data-faded", "true");
      await expect(row).toHaveAttribute("aria-disabled", "false");
      await expect(row).toHaveAttribute("aria-selected", "true");

      await sendKeys(app, ENTER);
      await expect(commandMenu(page)).toBeHidden();
      await expect(page).toHaveURL(
        /\/archived\?aq=Benchmark(%20|\+)against(%20|\+)staging$/u,
      );
      await expect(
        page.getByRole("textbox", { name: "Search archived" }),
      ).toHaveValue("Benchmark against staging");
    },
    { seed: mockupTasks(60) },
  );
});
