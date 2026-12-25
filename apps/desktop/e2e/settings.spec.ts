import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { cleanCreatedTasks, openTaskShell } from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import { fakeGhOf } from "./fake-gh.js";
import { type KeyEvent, sendKeys, shortcut } from "./key-events.js";
import { MACOS_TAG, withApp } from "./launch-app.js";
import {
  continueWithoutFlow,
  flowOption,
  NEW_TASK_URL,
} from "./new-task-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const APP_URL = "verdikt-app://app/";
const NEW_TASK = "What are we working on?";

test.afterEach(() => {
  cleanCreatedTasks();
});

const SECTIONS = [
  { name: "Appearance", path: "appearance" },
  { name: "Default editor", path: "editor" },
  { name: "Shortcuts", path: "shortcuts" },
  { name: "Notifications", path: "notifications" },
  { name: "Reports", path: "reports" },
  { name: "Scripts", path: "scripts" },
  { name: "Claude Code", path: "claude-code" },
  { name: "Text given to agents", path: "agents" },
  { name: "Organization", path: "organization" },
  { name: "About", path: "about" },
] as const;

function typed(text: string): KeyEvent[] {
  return [...text].flatMap((keyCode) => [
    { type: "keyDown" as const, keyCode, modifiers: [] },
    { type: "char" as const, keyCode, modifiers: [] },
    { type: "keyUp" as const, keyCode, modifiers: [] },
  ]);
}

const ENTER: KeyEvent[] = [
  { type: "keyDown", keyCode: "Enter", modifiers: [] },
  { type: "char", keyCode: "\r", modifiers: [] },
  { type: "keyUp", keyCode: "Enter", modifiers: [] },
];

function openSettingsKeys(app: ElectronApplication) {
  return sendKeys(app, shortcut("settings"));
}

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toHaveText(NEW_TASK);
  return page;
}

function heading(page: Page) {
  return page.getByRole("heading", { level: 1 });
}

async function openSettings(
  app: ElectronApplication,
  page: Page,
  section: string,
): Promise<void> {
  await openSettingsKeys(app);
  await expect(page).toHaveURL(`${APP_URL}settings/${section}`);
}

function fakeShell(): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(
    installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
    "echo",
  );
}

test("⌘, opens Settings on Organization, which offers Connect in solo", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);

    await openSettings(app, page, "organization");

    await expect(heading(page)).toHaveText("Organization");
    await expect(page.getByRole("button", { name: "Connect" })).toBeEnabled();
    await expect(
      page.getByRole("complementary", { name: "Sidebar" }),
    ).toHaveCount(0);
    await page.getByLabel("Server").fill("https://verdikt.example.com");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page).toHaveURL(`${APP_URL}settings/organization`);
  });
});

test("each section has its link and its address, and ⌘, reopens the last one visited", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "organization");
    const nav = page.getByRole("navigation", { name: "Settings" });
    await expect(
      nav
        .getByRole("group", { name: "Agents" })
        .getByRole("link", { name: "Scripts" }),
    ).toBeVisible();

    for (const { name, path } of SECTIONS) {
      await nav.getByRole("link", { name }).click();
      await expect(page).toHaveURL(`${APP_URL}settings/${path}`);
      await expect(heading(page)).toHaveText(name);
      await expect(nav.getByRole("link", { name })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
    await openSettingsKeys(app);
    await expect(page).toHaveURL(`${APP_URL}settings/about`);

    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(page).toHaveURL(NEW_TASK_URL);
    await expect(heading(page)).toHaveText(NEW_TASK);

    await openSettings(app, page, "about");
    await nav.getByRole("link", { name: "Shortcuts" }).click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(NEW_TASK_URL);
    await openSettings(app, page, "shortcuts");
  });
});

async function visitSettings(
  app: ElectronApplication,
  page: Page,
  leave: () => Promise<void>,
): Promise<void> {
  const from = page.url();
  await openSettingsKeys(app);
  const nav = page.getByRole("navigation", { name: "Settings" });
  for (const name of ["Shortcuts", "Secrets"]) {
    await nav.getByRole("link", { name }).click();
    await expect(heading(page)).toHaveText(name);
  }
  await leave();
  await expect(page).toHaveURL(from);
}

async function visitSettingsTwice(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await visitSettings(app, page, () => page.keyboard.press("Escape"));
  await visitSettings(app, page, () =>
    page.getByRole("link", { name: "Back to app" }).click(),
  );
}

test("Esc and Back to app go back to the screen Settings was opened from, whatever the sections looked at", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      const { taskId } = await openTaskShell(app, page);
      await visitSettingsTwice(app, page);
      expect(page.url()).toContain(`/tasks/${taskId}`);

      const main = page.getByRole("navigation", { name: "Main" });
      for (const [name, url] of [
        ["Archived", `${APP_URL}archived`],
        ["Flows", `${APP_URL}flows`],
        ["New task", NEW_TASK_URL],
      ] as const) {
        await main.getByRole("link", { name }).click();
        await expect(page).toHaveURL(url);
        await visitSettingsTwice(app, page);
      }

      await openWithoutFlow(page);
      const prompt = page.getByRole("textbox", { name: "Prompt" });
      await prompt.fill("Speed up the build");
      await visitSettingsTwice(app, page);
      expect(page.url()).toContain("flow=none");
      await expect(prompt).toHaveValue("Speed up the build");
    },
    { env: fakeShell() },
  );
});

async function openWithoutFlow(page: Page): Promise<void> {
  await flowOption(page, "No flow").click();
  await continueWithoutFlow(page).click();
}

test("the effort picked in Settings is the one New task proposes, and an effort picked in New task changes that launch only", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "organization");
    const nav = page.getByRole("navigation", { name: "Settings" });
    await nav.getByRole("link", { name: "Claude Code" }).click();
    await expect(
      page.getByRole("radio", { name: "High", exact: true }),
    ).toBeChecked();

    await page.getByRole("radio", { name: "Extra high", exact: true }).click();
    await expect(
      page.getByRole("radio", { name: "Extra high", exact: true }),
    ).toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await openWithoutFlow(page);

    const effort = page.getByRole("button", { name: /^Effort: /u });
    await expect(effort).toHaveAccessibleName("Effort: Extra high");
    await effort.click();
    await expect(page.getByRole("menuitemradio")).toHaveText([
      "Low",
      "Medium",
      "High",
      "Extra highDefault",
      "Max",
    ]);
    await page.getByRole("menuitemradio", { name: "Low", exact: true }).click();
    await expect(effort).toHaveAccessibleName("Effort: Low");

    await openSettings(app, page, "claude-code");
    await expect(
      page.getByRole("radio", { name: "Extra high", exact: true }),
    ).toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(effort).toHaveAccessibleName("Effort: Extra high");
  });
});

test("Notifications starts with every kind and the sound on, and keeps a switched-off kind", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "organization");
    const nav = page.getByRole("navigation", { name: "Settings" });

    await nav.getByRole("link", { name: "Notifications" }).click();
    for (const name of [
      "A session finished answering",
      "A session needs you",
      "A flow fails or finishes",
      "Someone comments",
      "Play a sound",
    ]) {
      await expect(page.getByRole("switch", { name })).toBeChecked();
    }
    await expect(
      page.getByRole("button", { name: "Send a test notification" }),
    ).toBeVisible();

    await page.getByRole("switch", { name: "Someone comments" }).click();
    await expect(
      page.getByRole("switch", { name: "Someone comments" }),
    ).not.toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await openSettings(app, page, "notifications");

    await expect(
      page.getByRole("switch", { name: "Someone comments" }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("switch", { name: "A session needs you" }),
    ).toBeChecked();
  });
});

test("Reports decides who writes a report, where it goes and what it carries", async () => {
  const userData = test.info().outputPath("user-data");
  fakeGhOf(userData).answer("signed-in");
  await withApp(userData, async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "organization");
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("link", { name: "Reports" })
      .click();
    const writer = page.getByRole("combobox", { name: "Who writes the issue" });
    const posts = page.getByRole("switch", {
      name: "Post with gh when signed in",
    });
    const actions = page.getByRole("switch", { name: "Attach recent actions" });
    await expect(writer).toHaveText("Claude");
    await expect(posts).toBeChecked();
    await expect(actions).toBeChecked();
    await expect(page.getByText("Always off")).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await writer.click();
    await page.getByRole("option", { name: "Me, as is" }).click();
    await expect(writer).toHaveText("Me, as is");
    await posts.click();
    await expect(posts).not.toBeChecked();
    await actions.click();
    await expect(actions).not.toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await page
      .getByRole("button", { name: "Report a problem", exact: true })
      .click();

    await expect(
      page.getByRole("button", { name: "Let Claude write it" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "View", exact: true }).click();
    const attached = page.getByRole("region", { name: "Attached diagnostics" });
    await expect(attached).toContainText("Logs");
    await expect(attached).not.toContainText("Recent actions");
    await page
      .getByRole("textbox", { name: "What happened?" })
      .fill("It is empty.");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /^Open in the browser/u }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: /^Create issue/u }),
    ).toHaveCount(0);
  });
});

test(
  "Shortcuts lists the fixed shortcuts of the platform, About the version and its channel",
  { tag: MACOS_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openSettings(app, page, "organization");
      const nav = page.getByRole("navigation", { name: "Settings" });

      await nav.getByRole("link", { name: "Shortcuts" }).click();
      const shortcuts = page.getByRole("list", { name: "Shortcuts" });
      await expect(shortcuts.getByRole("listitem")).toHaveCount(
        process.platform === "darwin" ? 26 : 28,
      );
      await expect(
        page.getByText(
          `Every ${process.platform === "darwin" ? "⌘ and ⌃" : "Ctrl"} shortcut also works while Claude has focus`,
          { exact: false },
        ),
      ).toBeVisible();

      await nav.getByRole("link", { name: "About" }).click();
      const { version, packaged } = await app.evaluate(
        ({ app: electronApp }) => ({
          version: electronApp.getVersion(),
          packaged: electronApp.isPackaged,
        }),
      );
      const channel = packaged ? "test" : "dev";
      await expect(
        page.getByText(`Version ${version} · ${channel} channel`),
      ).toBeVisible();
    });
  },
);

test("⌘, opens Settings while the terminal has focus, Esc goes back to the task, and the terminal keeps its output across a visit to Settings", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      await openTaskShell(app, page);
      const work = page.url();
      await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
      await sendKeys(app, [...typed("kept"), ...ENTER]);
      await expectTerminalText(page, "echo:kept");

      await expect(async () => {
        await openSettingsKeys(app);
        await expect(page).toHaveURL(`${APP_URL}settings/organization`, {
          timeout: 1000,
        });
      }).toPass();
      await expect(terminalScreen(page)).toHaveCount(0);
      await page.keyboard.press("Escape");

      await expect(page).toHaveURL(work);
      await expectTerminalText(page, "echo:kept");
    },
    { env: fakeShell() },
  );
});

test("Settings stays usable 360 px wide, with nothing scrolling sideways", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await page.setViewportSize({ width: 360, height: 720 });
    await openSettings(app, page, "organization");
    const nav = page.getByRole("navigation", { name: "Settings" });

    for (const { name } of SECTIONS) {
      await nav.getByRole("link", { name }).click();
      await expect(heading(page)).toHaveText(name);
      const overflow = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("main")].map(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      );
      expect(overflow.every((extra) => extra <= 0)).toBe(true);
    }
    await nav.getByRole("link", { name: "Organization" }).click();
    const connect = page.getByRole("button", { name: "Connect" });
    await connect.scrollIntoViewIfNeeded();
    await expect(connect).toBeInViewport();
    await connect.click();
    await expect(page).toHaveURL(`${APP_URL}settings/organization`);
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`every section of Settings meets WCAG 2.2 AA in the ${theme} theme`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /dark/ : /^(?!.*dark)/,
      );
      await openSettings(app, page, "organization");
      const nav = page.getByRole("navigation", { name: "Settings" });

      for (const { name } of SECTIONS) {
        await nav.getByRole("link", { name }).click();
        await expect(heading(page)).toHaveText(name);
        await expectNoAccessibilityViolations(page, { electron: true });
      }
    });
  });
}
