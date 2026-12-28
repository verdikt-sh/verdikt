import { mkdirSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import {
  FAKE_CLAUDE_VERSION,
  fakeClaudeEnv,
  installFakeClaude,
} from "./fake-claude.js";
import { firstWindowSeenBy } from "./first-document.js";
import { watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import { reopenApp } from "./server-screen.js";

const ASK = { VERDIKT_FIRST_LAUNCH: "ask" };
const PATH_WITHOUT_CLAUDE = "/usr/bin:/bin:/usr/sbin:/sbin";
const MISSING_REASON =
  "Needs a coding agent, and none is installed on this device.";
const INSTALL_COMMAND = "curl -fsSL https://claude.ai/install.sh | bash";
const SHELL_SEEN = "__verdiktShellSeen";

function welcome(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "Welcome to Verdikt" });
}

function lookupStatus(page: Page): Locator {
  return page.getByRole("main").getByRole("status");
}

function newTaskButton(page: Page): Locator {
  return page.getByRole("button", { name: "New task" });
}

function newTaskLink(page: Page): Locator {
  return page.getByRole("link", { name: "New task" });
}

function watchForTheShell(record: string): void {
  Reflect.set(window, record, false);
  new MutationObserver(() => {
    const shell = [...document.querySelectorAll("a, button")].some((entry) =>
      entry.textContent.includes("New task"),
    );
    if (shell) {
      Reflect.set(window, record, true);
    }
  }).observe(document, { childList: true, subtree: true });
}

async function openFirstWindow(app: ElectronApplication): Promise<Page> {
  return firstWindowSeenBy(app, {
    mark: SHELL_SEEN,
    install: (opened) => opened.addInitScript(watchForTheShell, SHELL_SEEN),
  });
}

function shellSeen(page: Page): Promise<boolean> {
  return page.evaluate(
    (record) => Reflect.get(window, record) === true,
    SHELL_SEEN,
  );
}

async function scanBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAccessibilityViolations(page, { electron: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

function missingReason(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("status")
    .filter({ hasText: MISSING_REASON });
}

async function expectTheAppWithoutFirstLaunch(
  page: Page,
  landing: Locator,
): Promise<void> {
  await expect(landing).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
}

test("without Claude Code, the first opening shows First launch before any shell, and Continue without agents goes into the app with New task greyed out", async () => {
  const userData = test.info().outputPath("user-data");
  const env = { ...ASK, PATH: PATH_WITHOUT_CLAUDE };
  await withApp(
    userData,
    async (app) => {
      const page = await openFirstWindow(app);

      await expect(welcome(page)).toBeVisible();
      await expect(lookupStatus(page).first()).toHaveText(
        "Claude Code is not installed",
      );
      expect(await shellSeen(page)).toBe(false);
      await expect(page.getByText(INSTALL_COMMAND)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Check again" }),
      ).toBeEnabled();
      await scanBothThemes(page);

      await page.getByRole("link", { name: "Continue without agents" }).click();

      await expect(missingReason(page)).toBeVisible();
      await expect(heading(page)).toHaveCount(0);
      expect(await shellSeen(page)).toBe(true);
      await expect(newTaskButton(page)).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await newTaskButton(page).focus();
      await expect(
        page.locator('[role="tooltip"]:not([data-state="closed"])'),
      ).toHaveText(MISSING_REASON);
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expectTheAppWithoutFirstLaunch(page, missingReason(page));
    },
    { env },
  );
});

test("with Claude Code, the first opening finds it, Open Verdikt goes into the app, and a relaunch opens the app", async () => {
  const userData = test.info().outputPath("user-data");
  const directory = test.info().outputPath("claude");
  mkdirSync(directory, { recursive: true });
  const bin = installFakeClaude(directory, join(directory, "state.jsonl"));
  const env = { ...ASK, ...fakeClaudeEnv(bin, "echo") };
  await withApp(
    userData,
    async (app) => {
      const page = await openFirstWindow(app);

      await expect(lookupStatus(page).first()).toHaveText(
        `Claude Code ${FAKE_CLAUDE_VERSION}`,
      );
      expect(await shellSeen(page)).toBe(false);
      await expect(page.getByText(join(bin, "claude"))).toBeVisible();
      await scanBothThemes(page);

      await page.getByRole("link", { name: /Open Verdikt/ }).click();

      await expect(heading(page)).toBeVisible();
      await expect(newTaskLink(page)).toBeVisible();
    },
    { env },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await expectTheAppWithoutFirstLaunch(page, heading(page));
    },
    { env },
  );
});

test("the first opening says it is looking for the agents for as long as the search has not answered", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app, { hold: ["agentProvider.find"] });

      await expect(welcome(page)).toBeVisible();
      await expect(lookupStatus(page)).toHaveText(
        "Looking for your coding agents…",
      );
      await expect(
        page.getByRole("button", { name: "Continue without agents" }),
      ).toBeDisabled();
      await scanBothThemes(page);
      await expect(lookupStatus(page)).toHaveText(
        "Looking for your coding agents…",
      );
    },
    { env: ASK },
  );
});
