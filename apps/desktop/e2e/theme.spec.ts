import { mkdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, goBackTo, openTaskShell } from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import { firstWindowSeenBy } from "./first-document.js";
import { sendKeys, shortcut } from "./key-events.js";
import { type LaunchOptions, withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const APP_URL = "verdikt-app://app/";
const BOOT_CONFIG = "boot-config.json";
const LIGHT_CODE = "rgb(247, 247, 247)";
const DARK_CODE = "rgb(15, 15, 15)";
const FOLLOW_SYSTEM_THEME: LaunchOptions = { followSystemTheme: true };
const DARK_AT_START = "__darkAtStart";

type ThemeName = "System" | "Light" | "Dark";

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openApp(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  return page;
}

async function openAppearance(page: Page): Promise<void> {
  await page.goto(`${APP_URL}settings/appearance`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Appearance",
  );
}

function openSettingsKeys(app: ElectronApplication) {
  return sendKeys(app, shortcut("settings"));
}

function card(page: Page, name: ThemeName) {
  return page
    .getByRole("radiogroup", { name: "Theme" })
    .getByRole("radio", { name });
}

function themeSource(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
}

function systemIsDark(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
}

function html(page: Page) {
  return page.locator("html");
}

async function openWatchedApp(app: ElectronApplication): Promise<Page> {
  const page = await firstWindowSeenBy(app, {
    mark: DARK_AT_START,
    install: (opened) =>
      opened.addInitScript(watchTheFirstDocument, DARK_AT_START),
  });
  await expect(heading(page)).toBeVisible();
  return page;
}

function watchTheFirstDocument(darkAtStart: string): void {
  const seen: boolean[] = [];
  Reflect.set(
    window,
    darkAtStart,
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
  Reflect.set(window, "__darkClassChanges", seen);
  new MutationObserver(() => {
    seen.push(document.documentElement.classList.contains("dark"));
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
}

function bootConfig(userData: string): Promise<string> {
  return readFile(join(userData, BOOT_CONFIG), "utf8");
}

test("Dark, Light then System change the page, the checked card and the native theme at once", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      await openAppearance(page);
      await expect(card(page, "System")).toBeChecked();

      await card(page, "Dark").click();
      await expect(html(page)).toHaveClass(/\bdark\b/);
      await expect(card(page, "Dark")).toBeChecked();
      await expect.poll(() => themeSource(app)).toBe("dark");

      await card(page, "Light").click();
      await expect(html(page)).not.toHaveClass(/\bdark\b/);
      await expect(card(page, "Light")).toBeChecked();
      await expect.poll(() => themeSource(app)).toBe("light");

      await card(page, "System").click();
      await expect(card(page, "System")).toBeChecked();
      await expect.poll(() => themeSource(app)).toBe("system");
      if (await systemIsDark(app)) {
        await expect(html(page)).toHaveClass(/\bdark\b/);
      } else {
        await expect(html(page)).not.toHaveClass(/\bdark\b/);
      }
    },
    FOLLOW_SYSTEM_THEME,
  );
});

test("a Dark chosen before a relaunch is there from the first script, with no switch on the way", async () => {
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app);
      await openAppearance(page);
      await card(page, "Light").click();
      await card(page, "Dark").click();
      await expect.poll(() => themeSource(app)).toBe("dark");
      await expect.poll(() => bootConfig(userData)).toBe('{"theme":"dark"}');
    },
    FOLLOW_SYSTEM_THEME,
  );

  await withApp(
    userData,
    async (app) => {
      const page = await openWatchedApp(app);

      expect(
        await page.evaluate(() => Reflect.get(window, "__darkAtStart")),
      ).toBe(true);
      await expect(html(page)).toHaveClass(/\bdark\b/);
      const changes: unknown = await page.evaluate(() =>
        Reflect.get(window, "__darkClassChanges"),
      );
      expect(changes).not.toContain(false);
      await openAppearance(page);
      await expect(card(page, "Dark")).toBeChecked();
      expect(await themeSource(app)).toBe("dark");
    },
    FOLLOW_SYSTEM_THEME,
  );
});

for (const [name, source] of [
  ["Light", "light"],
  ["System", "system"],
] as const) {
  test(`a ${name} chosen before a relaunch is still the theme after it`, async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await openApp(app);
        await openAppearance(page);
        await card(page, "Dark").click();
        await expect.poll(() => themeSource(app)).toBe("dark");
        await card(page, name).click();
        await expect.poll(() => themeSource(app)).toBe(source);
        await expect
          .poll(() => bootConfig(userData))
          .toBe(JSON.stringify({ theme: source }));
      },
      FOLLOW_SYSTEM_THEME,
    );

    await withApp(
      userData,
      async (app) => {
        const page = await openWatchedApp(app);

        expect(await themeSource(app)).toBe(source);
        const darkAtStart: unknown = await page.evaluate(() =>
          Reflect.get(window, "__darkAtStart"),
        );
        expect(darkAtStart).toBe(await systemIsDark(app));
        const changes: unknown = await page.evaluate(() =>
          Reflect.get(window, "__darkClassChanges"),
        );
        expect(changes).not.toContain(!(await systemIsDark(app)));
        await openAppearance(page);
        await expect(card(page, name)).toBeChecked();
      },
      FOLLOW_SYSTEM_THEME,
    );
  });
}

test("a lost boot config comes back from the host once it is ready", async () => {
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app);
      await openAppearance(page);
      await card(page, "Light").click();
      await card(page, "Dark").click();
      await expect.poll(() => bootConfig(userData)).toBe('{"theme":"dark"}');
    },
    FOLLOW_SYSTEM_THEME,
  );
  await rm(join(userData, BOOT_CONFIG));

  await withApp(
    userData,
    async (app) => {
      const page = await openApp(app);

      await expect.poll(() => themeSource(app)).toBe("dark");
      await expect(html(page)).toHaveClass(/\bdark\b/);
      await expect.poll(() => bootConfig(userData)).toBe('{"theme":"dark"}');
    },
    FOLLOW_SYSTEM_THEME,
  );
});

test("the terminal takes the colours of the theme chosen", async () => {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app);
      await openAppearance(page);
      await card(page, "Light").click();
      await expect(html(page)).not.toHaveClass(/\bdark\b/);
      await page.goto(APP_URL);
      await openTaskShell(app, page);
      const work = page.url();
      const background = page.locator(".xterm-scrollable-element");
      await expect(background).toHaveCSS("background-color", LIGHT_CODE);

      await page
        .getByRole("navigation", { name: "Main" })
        .click({ position: { x: 1, y: 4 } });
      await expect(async () => {
        await openSettingsKeys(app);
        await expect(page).toHaveURL(/settings/, { timeout: 1000 });
      }).toPass();
      await page
        .getByRole("navigation", { name: "Settings" })
        .getByRole("link", { name: "Appearance" })
        .click();
      await card(page, "Dark").click();
      await expect(html(page)).toHaveClass(/\bdark\b/);
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/u);
      await goBackTo(page, work);

      await expectTerminalText(page, "fake claude");
      await expect(background).toHaveCSS("background-color", DARK_CODE);
    },
    {
      ...FOLLOW_SYSTEM_THEME,
      env: fakeShellEnv(
        installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
        "echo",
      ),
    },
  );
});
