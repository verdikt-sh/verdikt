import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import {
  FAKE_CLAUDE_VERSION,
  fakeClaudeEnv,
  installFakeClaude,
  installSilentClaude,
} from "./fake-claude.js";
import { type HostCall, hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";

const APP_URL = "verdikt-app://app/";
const PATH_WITHOUT_CLAUDE = "/usr/bin:/bin:/usr/sbin:/sbin";
const MISSING_REASON =
  "Needs a coding agent, and none is installed on this device.";
const INSTALL_COMMAND = "curl -fsSL https://claude.ai/install.sh | bash";
const FIND_DEADLINE_MS = 2000;
const FIND_MARGIN_MS = 500;

function newTaskButton(page: Page): Locator {
  return page.getByRole("button", { name: "New task" });
}

function newTaskLink(page: Page): Locator {
  return page.getByRole("link", { name: "New task" });
}

function lookupStatus(page: Page): Locator {
  return page.getByRole("main").getByRole("status");
}

async function expectGreyedOutWithTheReason(
  page: Page,
  control: Locator,
): Promise<void> {
  await expect(control).toHaveAttribute("aria-disabled", "true");
  await control.focus();
  await expect(
    page.locator('[role="tooltip"]:not([data-state="closed"])'),
  ).toHaveText(MISSING_REASON);
  await control.blur();
}

async function scanBothThemes(page: Page): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAccessibilityViolations(page, { electron: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

function runningCommands(): string {
  return execFileSync("ps", ["-A", "-o", "command="], { encoding: "utf8" });
}

async function findCall(page: Page): Promise<HostCall | undefined> {
  const calls = await hostCalls(page);
  return calls.find((call) => call.procedure === "agentProvider.find");
}

test("without Claude Code, New task is greyed out with its reason, New task's screen says it in place of its form, and the Agents page says how to install one", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();

      await expect(
        page.getByRole("main").getByRole("status").filter({
          hasText: MISSING_REASON,
        }),
      ).toBeVisible();
      await expect(heading(page)).toHaveCount(0);
      await expectGreyedOutWithTheReason(page, newTaskButton(page));
      const notice = page.getByText("No coding agent found");
      await expect(notice).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Install one" }),
      ).toBeVisible();
      await scanBothThemes(page);

      await page.goto(`${APP_URL}settings/agents`);
      await expect(page.getByText("No coding agent found")).toBeVisible();
      const others = page.getByRole("region", { name: "Add an agent" });
      await expect(others.getByText(INSTALL_COMMAND)).toBeVisible();
      await expect(
        others.getByRole("button", {
          name: /^Copy the install command of /u,
        }),
      ).toHaveCount(3);
      await expect(
        page.getByRole("button", { name: "Check again" }),
      ).toHaveCount(1);
      await scanBothThemes(page);
    },
    { env: { PATH: PATH_WITHOUT_CLAUDE } },
  );
});

test("Install one opens First launch, whose Check again finds a claude put in the PATH, and ⌘↵ goes back into the app", async () => {
  const directory = test.info().outputPath("claude");
  const bin = join(directory, "fake-claude-bin");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.getByRole("link", { name: "Install one" }).click();

      await expect(
        page.getByRole("heading", { level: 1, name: "Welcome to Verdikt" }),
      ).toBeVisible();
      await expect(lookupStatus(page).first()).toHaveText(
        "Claude Code is not installed",
      );
      await expect(page.getByText(INSTALL_COMMAND)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Check again" }),
      ).toBeEnabled();
      await expect(
        page.getByRole("link", { name: "Continue without agents" }),
      ).toBeVisible();
      await scanBothThemes(page);

      await page
        .getByRole("button", {
          name: "Copy the install command of Claude Code",
        })
        .click();
      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByRole("listitem")
          .filter({ hasText: "Install command copied" }),
      ).toBeVisible();
      expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
        INSTALL_COMMAND,
      );

      installFakeClaude(directory, join(directory, "state.jsonl"));
      await page.getByRole("button", { name: "Check again" }).click();

      await expect(lookupStatus(page).first()).toHaveText(
        `Claude Code ${FAKE_CLAUDE_VERSION}`,
      );
      await expect(page.getByText(join(bin, "claude"))).toBeVisible();
      await expect(
        page.getByRole("link", { name: /Open Verdikt/ }),
      ).toBeVisible();
      await scanBothThemes(page);

      await page.keyboard.press("ControlOrMeta+Enter");

      await expect(heading(page)).toBeVisible();
      await expect(newTaskLink(page)).toBeVisible();
      await expect(page.getByText("No coding agent found")).toHaveCount(0);
    },
    { env: { PATH: `${bin}:${PATH_WITHOUT_CLAUDE}` } },
  );
});

test("First launch says it is looking for the agents for as long as the search has not answered", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await watchHostCalls(app, { hold: ["agentProvider.find"] });
    await expect(heading(page)).toBeVisible();
    await expect(newTaskLink(page)).toBeVisible();

    await page.goto(`${APP_URL}first-launch`);

    await expect(lookupStatus(page)).toHaveText(
      "Looking for your coding agents…",
    );
    await expect(
      page.getByText("In your PATH and the usual install folders"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Check again" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Continue without agents" }),
    ).toBeDisabled();
    await scanBothThemes(page);
    await expect(lookupStatus(page)).toHaveText(
      "Looking for your coding agents…",
    );
  });
});

test("with Claude Code, the Agents page gives its version and path, and nothing is greyed out", async () => {
  const directory = test.info().outputPath("claude");
  mkdirSync(directory, { recursive: true });
  const bin = installFakeClaude(directory, join(directory, "state.jsonl"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await page.goto(`${APP_URL}settings/agents`);

      await expect(
        page.getByText(`${FAKE_CLAUDE_VERSION} · ${join(bin, "claude")}`),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Check again" }).first(),
      ).toBeEnabled();
      await scanBothThemes(page);

      await page.goto(APP_URL);
      await expect(heading(page)).toBeVisible();
      await expect(newTaskLink(page)).toBeVisible();
      await expect(page.getByText("No coding agent found")).toHaveCount(0);
    },
    { env: fakeClaudeEnv(bin, "echo") },
  );
});

test(
  "a claude whose --version never answers holds back neither the window nor the answer past 2 s, and is gone at quit",
  { tag: TIMING_TAG },
  async () => {
    const script = installSilentClaude(test.info().outputPath("claude"));
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await watchHostCalls(app);
        await expect(heading(page)).toBeVisible();
        const shownAt = await page.evaluate(() => performance.now());

        const asked = await findCall(page);
        expect(asked).toBeDefined();
        expect(asked?.answeredAt ?? Number.POSITIVE_INFINITY).toBeGreaterThan(
          shownAt,
        );
        await expect
          .poll(async () => (await findCall(page))?.answeredAt ?? null, {
            timeout: 10_000,
          })
          .not.toBeNull();
        const answered = await findCall(page);
        const tookMs = (answered?.answeredAt ?? 0) - (answered?.sentAt ?? 0);
        expect(tookMs).toBeGreaterThanOrEqual(FIND_DEADLINE_MS - 100);
        expect(tookMs).toBeLessThanOrEqual(FIND_DEADLINE_MS + FIND_MARGIN_MS);

        await page.goto(`${APP_URL}settings/agents`);
        await expect(page.getByText(script, { exact: true })).toBeVisible();
        await expect(heading(page)).toHaveCount(0);
      },
      { env: { PATH: `${dirname(script)}:${PATH_WITHOUT_CLAUDE}` } },
    );

    expect(runningCommands()).not.toContain(script);
  },
);
