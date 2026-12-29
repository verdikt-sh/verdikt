import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { FAKE_ISSUE, type FakeGhMode, fakeGhOf } from "./fake-gh.js";
import { shortcut } from "./key-events.js";
import { LINUX_TAG, withApp } from "./launch-app.js";
import {
  addRepository,
  heading,
  openNewTask,
  outsideAnyRepo,
  removeScratch,
} from "./new-task-screen.js";
import { homeOf, type ScriptRepo } from "./script-tasks.js";
import { commandMenu } from "./server-screen.js";
import { startHookedSession, typeHook } from "./session-status-screen.js";
import { openedExternally, stubOpenExternal } from "./terminal-links.js";

const WORDS = "The list is empty after a restart. It was full before.";

const TITLE = "The list is empty after a restart";

const FORM = "https://github.com/verdikt-sh/verdikt/issues/new";

const TOO_LONG = 9000;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  removeScratch();
});

function reportBox(page: Page): Locator {
  return page.getByRole("textbox", { name: "What happened?" });
}

function review(page: Page): Locator {
  return page.getByRole("dialog", { name: "Review the issue" });
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function clipboardText(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

function fromHelp(app: ElectronApplication): Promise<void> {
  return app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.find((menu) => menu.role === "help")
      ?.submenu?.items.find((entry) => entry.label === "Report a problem…")
      ?.click();
  });
}

function fromSidebar(page: Page): Promise<void> {
  return page
    .getByRole("button", { name: "Report a problem", exact: true })
    .click();
}

async function fromCommandMenu(
  app: ElectronApplication,
  page: Page,
  row: string,
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, sent) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    for (const event of sent) contents?.sendInputEvent(event);
  }, shortcut("command-menu"));
  const menu = commandMenu(page);
  await menu.getByRole("combobox").fill("report a problem");
  await menu.getByRole("option", { name: row }).click();
}

async function leaveBox(page: Page): Promise<void> {
  await expect(reportBox(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(reportBox(page)).toHaveCount(0);
}

async function reviewed(page: Page, words: string): Promise<Locator> {
  await reportBox(page).fill(words);
  await page.getByRole("button", { name: "Send as is" }).click();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  const dialog = review(page);
  await expect(dialog.getByRole("textbox", { name: "Title" })).toBeVisible();
  return dialog;
}

async function textShown(dialog: Locator): Promise<string> {
  const sections: string[] = [];
  const issue = dialog.getByRole("region", { name: "The issue" });
  for (const section of await issue.getByRole("region").all()) {
    const title = await section.getAttribute("aria-label");
    const notes = await section.getByText(/^_.*_$/u).allTextContents();
    const text = await section.getByRole("textbox").inputValue();
    sections.push([`### ${title ?? ""}`, ...notes, text].join("\n\n"));
  }
  const marker = await dialog
    .getByText("<!-- verdikt:from-app -->")
    .textContent();
  return `${[...sections, marker].join("\n\n")}\n`;
}

async function withGh(
  mode: FakeGhMode,
  use: (
    app: ElectronApplication,
    page: Page,
    gh: ReturnType<typeof fakeGhOf>,
  ) => Promise<void>,
): Promise<void> {
  const userData = test.info().outputPath("user-data");
  const gh = fakeGhOf(userData);
  gh.answer(mode);
  await withApp(userData, async (app) => {
    await stubOpenExternal(app);
    const page = await app.firstWindow();
    await expect(heading(page)).toBeVisible();
    await use(app, page, gh);
  });
}

test(
  "a problem is reported from Help, the sidebar or ⌘K, and gh posts exactly what the review showed",
  { tag: LINUX_TAG },
  async () => {
    await withGh("signed-in", async (app, page, gh) => {
      await fromHelp(app);
      await leaveBox(page);
      await fromCommandMenu(app, page, "Report a problem…");
      await leaveBox(page);
      await fromSidebar(page);
      await expect(reportBox(page)).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Review", exact: true }),
      ).toBeDisabled();
      await expectNoAccessibilityViolations(page, { electron: true });

      const dialog = await reviewed(page, WORDS);
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        new RegExp(`^${TITLE}`, "u"),
      );
      await expectNoAccessibilityViolations(page, { electron: true });
      await dialog.getByRole("textbox", { name: "Title" }).fill("Empty list");
      await dialog
        .getByRole("textbox", { name: "What happened" })
        .fill("Empty, every time.");
      const shown = await textShown(dialog);
      await dialog.getByRole("button", { name: /^Create issue/u }).click();

      await expect(
        toast(page, `Issue #${String(FAKE_ISSUE.number)} created`),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
      const [issue, ...others] = gh.issues();
      expect(others).toEqual([]);
      expect(issue?.args).toContain("--title=Empty list");
      expect(issue?.stdin).toBe(shown);
      expect(shown).toContain("Empty, every time.");
      await page.getByRole("button", { name: "Open on GitHub" }).click();
      await expect.poll(() => openedExternally(app)).toEqual([FAKE_ISSUE.url]);
    });
  },
);

test("the session on screen goes with its report", async () => {
  await withGh("signed-in", async (app, page) => {
    scratch.push(await startHookedSession(app, page, "Zanzibar lighthouse"));
    await typeHook(page, "UserPromptSubmit", { prompt: "Zanzibar lighthouse" });
    await fromCommandMenu(app, page, "Report a problem with this session…");
    await expect(page.getByText("those of this session")).toBeVisible();
    const dialog = await reviewed(page, WORDS);

    const diagnostics = dialog.getByRole("textbox", { name: "Diagnostics" });
    await expect(diagnostics).toHaveValue(/UserPromptSubmit \w/u);
    await expect(diagnostics).not.toHaveValue(/Zanzibar/u);
  });
});

test("without gh, the report is finished in the browser, on a form already filled", async () => {
  await withGh("signed-out", async (app, page, gh) => {
    await fromSidebar(page);
    const dialog = await reviewed(page, WORDS);
    await dialog
      .getByRole("textbox", { name: "Diagnostics" })
      .fill("Verdikt 1.0.0");
    await dialog.getByRole("button", { name: /^Open in the browser/u }).click();

    await expect(toast(page, "Finish in the browser")).toBeVisible();
    const [url = ""] = await openedExternally(app);
    expect(url.startsWith(FORM)).toBe(true);
    const params = [...new URL(url).searchParams.values()];
    expect(params).toContain(WORDS);
    expect(params.join("\n")).toContain("Verdikt 1.0.0");
    expect(gh.issues()).toEqual([]);
  });
});

test("what the form has no room for goes to the clipboard", async () => {
  await withGh("signed-out", async (app, page) => {
    await fromSidebar(page);
    const dialog = await reviewed(page, WORDS);
    const long = "log line ".repeat(TOO_LONG / "log line ".length);
    await dialog.getByRole("textbox", { name: "Diagnostics" }).fill(long);
    await dialog.getByRole("button", { name: /^Open in the browser/u }).click();

    await expect(toast(page, "Logs or screenshots")).toBeVisible();
    expect(await clipboardText(app)).toContain(long);
    const [url = ""] = await openedExternally(app);
    expect([...new URL(url).searchParams.values()]).toContain(WORDS);
  });
});

test("a report gh could not post stays whole, and is sent again", async () => {
  await withGh("fails", async (_app, page, gh) => {
    await fromSidebar(page);
    const dialog = await reviewed(page, WORDS);
    await dialog.getByRole("textbox", { name: "Title" }).fill("Still here");
    const create = dialog.getByRole("button", { name: /^Create issue/u });
    await create.click();

    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Still here",
    );
    gh.answer("signed-in");
    await create.click();
    await expect(toast(page, "created")).toBeVisible();
    expect(gh.issues()).toHaveLength(2);
  });
});

test("a private value is hidden from the report, and shown apart to its author", async () => {
  await withGh("signed-in", async (app, page, gh) => {
    const home = await homeOf(app);
    await fromSidebar(page);
    const dialog = await reviewed(page, `Nothing opens in ${home}/notes.`);
    await dialog.getByRole("button", { name: "Show what was hidden" }).click();
    await expect(
      dialog.getByRole("region", { name: "Hidden values" }),
    ).toContainText(home);
    await dialog.getByRole("button", { name: /^Create issue/u }).click();

    await expect(toast(page, "created")).toBeVisible();
    const [issue] = gh.issues();
    expect(issue?.stdin).toContain("Nothing opens in");
    expect(issue?.stdin).not.toContain(home);
    expect(issue?.args.join(" ")).not.toContain(home);
  });
});

test("Report on a failure carries the log lines of what failed", async () => {
  await withGh("signed-in", async (app, page) => {
    const notes = outsideAnyRepo("notes");
    mkdirSync(notes, { recursive: true });
    await openNewTask(app, page);
    await addRepository(app, page, notes);
    await toast(page, "That folder is not in a git repository.")
      .getByRole("button", { name: "Report" })
      .click();
    await expect(reportBox(page)).toBeFocused();
    const dialog = await reviewed(page, WORDS);

    const diagnostics = dialog.getByRole("textbox", { name: "Diagnostics" });
    await expect(diagnostics).toHaveValue(/REPO\.NOT_A_REPOSITORY/u);
    await expect(diagnostics).toHaveValue(
      /rpc call failed procedure=\S*repo\.add request=/u,
    );
  });
});
