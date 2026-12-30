import { mkdirSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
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
  { name: "General", path: "general" },
  { name: "Appearance", path: "appearance" },
  { name: "Notifications", path: "notifications" },
  { name: "Shortcuts", path: "shortcuts" },
  { name: "Agents", path: "agents" },
  { name: "Open in", path: "open-in" },
  { name: "Scripts", path: "scripts" },
  { name: "Organizations", path: "organizations" },
  { name: "Secrets", group: "All organizations", path: "common/secrets" },
  { name: "Secrets", group: "Personal", path: "personal/secrets" },
] as const;

const MOVED = [
  { from: "about", to: "general" },
  { from: "reports", to: "general" },
  { from: "claude-code", to: "agents" },
  { from: "editor", to: "open-in" },
] as const;

function linkTo(nav: Locator, section: (typeof SECTIONS)[number]): Locator {
  const within =
    "group" in section
      ? nav.getByRole("group", { name: section.group, exact: true })
      : nav;
  return within.getByRole("link", { name: section.name, exact: true });
}

function personalSecrets(nav: Locator): Locator {
  return nav
    .getByRole("group", { name: "Personal", exact: true })
    .getByRole("link", { name: "Secrets", exact: true });
}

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

test("⌘, opens Settings on General, whose Organizations leads to the form that connects in solo", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);

    await openSettings(app, page, "general");
    await expect(heading(page)).toHaveText("General");
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("link", { name: "Organizations", exact: true })
      .click();

    await expect(heading(page)).toHaveText("Organizations");
    await expect(page.getByRole("button", { name: "Connect" })).toBeEnabled();
    await expect(
      page.getByRole("complementary", { name: "Sidebar" }),
    ).toHaveCount(0);
    await page.getByLabel("Server").fill("https://verdikt.example.com");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page).toHaveURL(`${APP_URL}settings/organizations`);
  });
});

test("each section has its link and its address, and ⌘, reopens the last one visited", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    const nav = page.getByRole("navigation", { name: "Settings" });
    await expect(
      nav
        .getByRole("group", { name: "Work" })
        .getByRole("link", { name: "Scripts" }),
    ).toBeVisible();

    for (const section of SECTIONS) {
      await linkTo(nav, section).click();
      await expect(page).toHaveURL(`${APP_URL}settings/${section.path}`);
      await expect(heading(page)).toHaveText(section.name);
      await expect(linkTo(nav, section)).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
    await openSettingsKeys(app);
    await expect(page).toHaveURL(`${APP_URL}settings/personal/secrets`);

    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(page).toHaveURL(NEW_TASK_URL);
    await expect(heading(page)).toHaveText(NEW_TASK);

    await openSettings(app, page, "personal/secrets");
    await nav.getByRole("link", { name: "Shortcuts" }).click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(NEW_TASK_URL);
    await openSettings(app, page, "shortcuts");
  });
});

test("each section opens at its top, however far the last one was scrolled", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await page.setViewportSize({ width: 1000, height: 400 });
    await openSettings(app, page, "general");
    const nav = page.getByRole("navigation", { name: "Settings" });
    await nav.getByRole("link", { name: "Shortcuts" }).click();
    await expect(heading(page)).toHaveText("Shortcuts");
    await page.getByRole("listitem").last().scrollIntoViewIfNeeded();
    await expect(heading(page)).not.toBeInViewport();

    await nav.getByRole("link", { name: "Notifications" }).click();

    await expect(heading(page)).toHaveText("Notifications");
    await expect(heading(page)).toBeInViewport();

    await page.goBack();
    await expect(heading(page)).toHaveText("Shortcuts");
    await expect(page.getByRole("listitem").last()).toBeInViewport();
  });
});

test("an old address of a section leads to where it went", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    for (const { from, to } of MOVED) {
      await page.goto(`${APP_URL}settings/${from}`);
      await expect(page).toHaveURL(`${APP_URL}settings/${to}`);
    }
  });
});

test("the search finds a setting from any page, Enter shows it, and Esc clears the search before it closes Settings", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    await page.setViewportSize({ width: 1000, height: 420 });
    const field = page.getByRole("searchbox", { name: "Search settings" });

    await field.fill("unread");
    const results = page.getByRole("group", { name: "Results" });
    await expect(results.getByRole("link").first()).toHaveText(
      /^Mark as unread/u,
    );
    await expectNoAccessibilityViolations(page, { electron: true });
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(`${APP_URL}settings/shortcuts`);
    const row = page
      .getByRole("listitem")
      .filter({ hasText: "Mark as unread" });
    await expect(row).toBeInViewport();
    await expect
      .poll(() => row.evaluate((shown) => shown.getAnimations().length))
      .toBeGreaterThan(0);
    await expect(field).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(page).toHaveURL(`${APP_URL}settings/shortcuts`);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(NEW_TASK_URL);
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
  await nav.getByRole("link", { name: "Shortcuts" }).click();
  await expect(heading(page)).toHaveText("Shortcuts");
  await personalSecrets(nav).click();
  await expect(heading(page)).toHaveText("Secrets");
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

test("after a search, Esc from the page clears it first, then goes back to the screen behind", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    const main = page.getByRole("navigation", { name: "Main" });
    await main.getByRole("link", { name: "Flows" }).click();
    await expect(page).toHaveURL(`${APP_URL}flows`);
    await openSettingsKeys(app);
    const field = page.getByRole("searchbox", { name: "Search settings" });
    await field.fill("who writes");
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await expect(
      page.getByRole("status").filter({ hasText: "shown in General" }),
    ).toHaveText("Who writes the issue shown in General");

    await page.getByRole("radio", { name: "Me", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(heading(page)).toHaveText("General");
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`${APP_URL}flows`);
  });
});

async function openWithoutFlow(page: Page): Promise<void> {
  await flowOption(page, "No flow").click();
  await continueWithoutFlow(page).click();
}

test("the effort picked in Settings is the one New task proposes, and an effort picked in New task changes that launch only", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    const efforts = page.getByRole("radiogroup", {
      name: "Default effort of Claude Code",
    });
    const nav = page.getByRole("navigation", { name: "Settings" });
    await nav.getByRole("link", { name: "Agents" }).click();
    await expect(
      efforts.getByRole("radio", { name: "High", exact: true }),
    ).toBeChecked();

    await efforts
      .getByRole("radio", { name: "Extra high", exact: true })
      .click();
    await expect(
      efforts.getByRole("radio", { name: "Extra high", exact: true }),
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

    await openSettings(app, page, "agents");
    await expect(
      efforts.getByRole("radio", { name: "Extra high", exact: true }),
    ).toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(effort).toHaveAccessibleName("Effort: Extra high");
  });
});

test("Notifications starts with every kind of a session and the sound on, and keeps a switched-off kind", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    const nav = page.getByRole("navigation", { name: "Settings" });
    const flows = page.getByRole("switch", { name: "Flow failed or finished" });

    await nav.getByRole("link", { name: "Notifications" }).click();
    for (const name of [
      "Needs you",
      "Finished answering",
      "Flow failed or finished",
      "Play a sound",
    ]) {
      await expect(page.getByRole("switch", { name })).toBeChecked();
    }
    await expect(
      page.getByRole("button", { name: "Send a test notification" }),
    ).toBeVisible();
    await expect(page.getByRole("switch", { name: "Comments" })).toHaveCount(0);

    await flows.focus();
    await page.keyboard.press("Space");
    await expect(flows).not.toBeChecked();
    await page.getByRole("link", { name: "Back to app" }).click();
    await openSettings(app, page, "notifications");

    await expect(flows).not.toBeChecked();
    await expect(page.getByRole("switch", { name: "Needs you" })).toBeChecked();
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});

test("Secrets keeps a secret without ever showing its value, until it is deleted", async () => {
  const value = "planted-secret-value-0001";
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    await personalSecrets(
      page.getByRole("navigation", { name: "Settings" }),
    ).click();
    const add = page.getByRole("button", { name: "Add a secret" });
    await add.click();
    await page.getByLabel("Name", { exact: true }).fill("DEPLOY_TOKEN");
    await page.getByLabel("Value", { exact: true }).fill(value);
    await page.getByRole("button", { name: /^Save/u }).click();

    const kept = page
      .getByRole("list", { name: /^Secrets kept on/u })
      .getByRole("listitem");
    await expect(kept).toHaveCount(1);
    await expect(kept).toContainText("DEPLOY_TOKEN");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.content()).not.toContain(value);
    await expectNoAccessibilityViolations(page, { electron: true });

    await page.getByRole("button", { name: "Delete DEPLOY_TOKEN" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Delete/u })
      .click();
    await expect(kept).toHaveCount(0);
    await expect(add).toBeFocused();
  });
});

test("Problem reports decides who writes a report, where it goes and what it carries", async () => {
  const userData = test.info().outputPath("user-data");
  fakeGhOf(userData).answer("signed-in");
  await withApp(userData, async (app) => {
    const page = await openApp(app);
    await openSettings(app, page, "general");
    const writer = page.getByRole("radiogroup", {
      name: "Who writes the issue",
    });
    const posts = page.getByRole("switch", {
      name: "Post with the GitHub CLI",
    });
    const actions = page.getByRole("switch", {
      name: "Attach your last actions",
    });
    await expect(writer.getByRole("radio", { name: "Claude" })).toBeChecked();
    await expect(posts).toBeChecked();
    await expect(actions).toBeChecked();
    await expect(
      page.getByText("Your prompts are never attached."),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    const me = writer.getByRole("radio", { name: "Me", exact: true });
    await me.click();
    await expect(me).toBeChecked();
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
  "Shortcuts lists the shortcuts of the platform and says which are fixed, General the version and its channel",
  { tag: MACOS_TAG },
  async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app);
      await openSettings(app, page, "general");
      const nav = page.getByRole("navigation", { name: "Settings" });

      await nav.getByRole("link", { name: "Shortcuts" }).click();
      const shortcuts = page.getByRole("region", { name: "Settings" });
      await expect(shortcuts.getByRole("listitem")).toHaveCount(
        process.platform === "darwin" ? 28 : 30,
      );
      await expect(shortcuts.getByText("Fixed", { exact: true })).toHaveCount(
        process.platform === "darwin" ? 5 : 7,
      );

      await nav.getByRole("link", { name: "General" }).click();
      const { version, packaged } = await app.evaluate(
        ({ app: electronApp }) => ({
          version: electronApp.getVersion(),
          packaged: electronApp.isPackaged,
        }),
      );
      const channel = packaged ? "test" : "dev";
      await expect(
        page.getByText(`Verdikt ${version} · ${channel} channel`),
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
        await expect(page).toHaveURL(`${APP_URL}settings/general`, {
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
    await openSettings(app, page, "general");
    const nav = page.getByRole("navigation", { name: "Settings" });

    for (const section of SECTIONS) {
      await linkTo(nav, section).click();
      await expect(heading(page)).toHaveText(section.name);
      const overflow = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("main")].map(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      );
      expect(overflow.every((extra) => extra <= 0)).toBe(true);
      const cut = await page
        .getByRole("region", { name: "Settings" })
        .locator("section > :first-child")
        .getByText(/./u)
        .evaluateAll((texts) =>
          texts
            .filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)
            .map(({ textContent }) => textContent),
        );
      expect(cut).toEqual([]);
    }
    await nav.getByRole("link", { name: "Organizations", exact: true }).click();
    const connect = page.getByRole("button", { name: "Connect" });
    await connect.scrollIntoViewIfNeeded();
    await expect(connect).toBeInViewport();
    await connect.click();
    await expect(page).toHaveURL(`${APP_URL}settings/organizations`);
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
      await openSettings(app, page, "general");
      const nav = page.getByRole("navigation", { name: "Settings" });

      for (const section of SECTIONS) {
        await linkTo(nav, section).click();
        await expect(heading(page)).toHaveText(section.name);
        await expectNoAccessibilityViolations(page, { electron: true });
      }
    });
  });
}
