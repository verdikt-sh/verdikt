import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import {
  type ClaudePrintModel,
  fakeClaudeModels,
  probeStarts,
} from "./fake-claude-models.js";
import {
  backgroundAnswers,
  claudeSettings,
  fakeClaudeState,
} from "./fake-claude.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  menuButton,
  openNewTask,
  prompt,
  removeScratch,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { reopenApp } from "./server-screen.js";
import {
  argumentAfter,
  claudeStarts,
  nextClaudeStart,
  sessionRow,
} from "./session-screen.js";
import { showTaskView } from "./session-status-screen.js";

const ALIASES = [
  "FableFor the hardest tasks",
  "OpusFor complex tasks",
  "SonnetFast and capable",
  "HaikuFastest, for small tasks",
];

function listed(
  value: string,
  more: Partial<ClaudePrintModel> = {},
): ClaudePrintModel {
  return {
    value,
    displayName: value,
    description: null,
    supportedEffortLevels: null,
    supportsFastMode: false,
    disabled: false,
    resolvedModel: null,
    ...more,
  };
}

const SCENARIO = {
  models: [
    listed("default", {
      displayName: "Default (recommended)",
      description: "Opus 5.5",
      resolvedModel: "claude-opus-5-5",
    }),
    listed("opus", {
      displayName: "Opus 5.5",
      description: "Most capable",
      resolvedModel: "claude-opus-5-5",
      supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
      supportsFastMode: true,
    }),
    listed("claude-opus-4-8", {
      displayName: "Opus 4.8",
      description: "Legacy",
      supportedEffortLevels: ["low", "medium", "high"],
      supportsFastMode: true,
    }),
    listed("claude-sonnet-4-6", {
      displayName: "Sonnet 4.6",
      description: "Retired",
      disabled: true,
    }),
  ],
  appliedModel: "claude-opus-4-8",
  ownSettings: null,
  silent: false,
};

const LISTED = ALIASES.map((row) => row.replace(/^Opus/u, "Opus 5.5"));

const MORE_MODELS = "More models";

const OLDER = ["Opus 4.8Legacy · Default in Claude Code"];

const FAST_MODE = "Fast mode, billed in usage credits";
const PROMPT = "Fix the login";
const NOT_OFFERED =
  "The agent of this session no longer offers its model. Start a new session with another model.";

const WITHOUT_LEGACY = {
  ...SCENARIO,
  models: SCENARIO.models.filter((model) => model.value !== "claude-opus-4-8"),
  appliedModel: null,
};

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  removeScratch();
  for (const made of scratch.splice(0)) made.remove();
});

function repo(): ScriptRepo {
  const made = repoWithoutLaunch();
  scratch.push(made);
  return made;
}

async function choose(page: Page, label: string, item: RegExp): Promise<void> {
  await menuButton(page, label).click();
  await page.getByRole("menuitemradio", { name: item }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function chooseOlderModel(page: Page): Promise<void> {
  await menuButton(page, "Model").click();
  await page.getByRole("menuitem", { name: MORE_MODELS }).click();
  await page.getByRole("menuitemradio", { name: /^Opus 4\.8/u }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function listRead(app: ElectronApplication, page: Page): Promise<void> {
  await openNewTask(app, page);
  await expect.poll(() => probeStarts().length).toBeGreaterThan(0);
  await expect(menuButton(page, "Model")).toBeVisible();
}

function brightness(answer: string): "dark" | "light" | "none" {
  const red = /([0-9a-f]{4})\/[0-9a-f]{4}\/[0-9a-f]{4}/u.exec(answer)?.[1];
  if (red === undefined) {
    return "none";
  }
  return Number.parseInt(red, 16) < 0x8000 ? "dark" : "light";
}

async function listShown(app: ElectronApplication, page: Page): Promise<void> {
  await listRead(app, page);
  await modelItems(page);
  await expect(page.getByRole("menuitemradio")).toHaveText(LISTED);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

function fastModeToggle(page: Page) {
  return page.getByRole("button", { name: FAST_MODE });
}

async function modelItems(page: Page): Promise<void> {
  await menuButton(page, "Model").click();
  await expect(page.getByRole("menu")).toBeVisible();
}

test("the Model menu marks the alias that points to the model Claude Code uses by default", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listRead(app, page);
      await modelItems(page);

      await expect(
        page.getByRole("menuitemradio", { name: /^Opus 5\.5/u }),
      ).toHaveText("Opus 5.5For complex tasks · Default in Claude Code");
    },
    {
      env: fakeClaudeModels({ ...SCENARIO, appliedModel: "claude-opus-5-5" }),
    },
  );
});

test("the Model menu lists what Claude Code lists, merged with the aliases, without a disabled model, the default one marked", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await modelItems(page);

      await expect(page.getByRole("menuitemradio")).toHaveText(LISTED);
      await page.getByRole("menuitem", { name: MORE_MODELS }).click();
      await expect(page.getByRole("menuitemradio")).toHaveText([
        ...LISTED,
        ...OLDER,
      ]);
      await expect(
        page.getByRole("menuitemradio", { name: /^Sonnet 4\.6/u }),
      ).toHaveCount(0);
    },
    { env: fakeClaudeModels(SCENARIO) },
  );

  expect(probeStarts()).toEqual([
    {
      args: [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--settings",
        '{"disableAllHooks":true}',
      ],
      cwd: "/",
    },
  ]);
  expect(claudeStarts()).toEqual([]);
});

test("claude is asked to follow its terminal, whose background is the app's theme at each start, unless the user gave Claude Code a theme of their own", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listShown(app, page);
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("html")).toHaveClass(/dark/u);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);

      const inDark = await nextClaudeStart(0);
      expect(claudeSettings(inDark.args)).toMatchObject({ theme: "auto" });
      await expect
        .poll(() => backgroundAnswers(fakeClaudeState()).map(brightness))
        .toEqual(["dark"]);

      await page.emulateMedia({ colorScheme: "light" });
      await expect(page.locator("html")).not.toHaveClass(/dark/u);
      await page
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 2, name: "New session" })
        .click();
      await submitSession(page, "Add a test");

      await nextClaudeStart(1);
      await expect
        .poll(() => backgroundAnswers(fakeClaudeState()).map(brightness))
        .toEqual(["dark", "light"]);
    },
    {
      env: {
        ...fakeClaudeModels({ ...SCENARIO, ownSettings: { theme: "dark" } }),
        FAKE_AGENT_ASK_BACKGROUND: "1",
      },
    },
  );
});

test("a session whose Claude Code has every hook turned off is marked in its header, says why in full on hover, and keeps its titles whole down to the smallest window", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listShown(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);
      await nextClaudeStart(0);
      const banner = page.getByRole("banner");
      const mark = banner
        .locator('[data-slot="tooltip-trigger"]')
        .filter({ hasText: /^No status$/u });
      const cutTitles = (): Promise<string[]> =>
        banner
          .locator("a, h1")
          .evaluateAll((titles) =>
            titles
              .filter((title) => title.scrollWidth > title.clientWidth)
              .map((title) => title.textContent),
          );

      await expect(mark).toBeVisible();
      await expect(banner.locator("a, h1")).toHaveText([PROMPT, PROMPT]);
      expect(await cutTitles()).toEqual([]);

      await app.evaluate(({ BrowserWindow }) => {
        const [window] = BrowserWindow.getAllWindows();
        const [width = 0, height = 0] = window?.getMinimumSize() ?? [];
        window?.setSize(width, height);
      });
      await expect
        .poll(() => page.evaluate(() => window.innerWidth))
        .toBeLessThanOrEqual(720);
      await expect(mark).toBeVisible();
      expect(await cutTitles()).toEqual([]);

      await mark.hover();
      await expect(page.getByRole("tooltip")).toHaveText(
        "No status: hooks are off in Claude Code. Remove disableAllHooks from its settings, then resume the session.",
      );
    },
    {
      env: fakeClaudeModels({
        ...SCENARIO,
        ownSettings: { disableAllHooks: true },
      }),
    },
  );
});

test("claude keeps the theme of their own the user gave it", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listShown(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);

      const start = await nextClaudeStart(0);
      expect(claudeSettings(start.args)).not.toHaveProperty("theme");
    },
    {
      env: fakeClaudeModels({
        ...SCENARIO,
        ownSettings: { theme: "custom:mine" },
      }),
    },
  );
});

test("a Claude Code too old to list its models leaves the four aliases", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await expect.poll(() => probeStarts().length).toBe(1);
      await modelItems(page);

      await expect(page.getByRole("menuitemradio")).toHaveText(ALIASES);
    },
    { env: fakeClaudeModels(null) },
  );

  expect(claudeStarts()).toEqual([]);
});

test("the next launch shows the last list at once, while Claude Code has not answered again", async () => {
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await modelItems(page);
      await expect(page.getByRole("menuitemradio")).toHaveText(LISTED);
    },
    { env: fakeClaudeModels(SCENARIO) },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await watchHostCalls(app);
      await openNewTask(app, page);
      await modelItems(page);

      await expect(page.getByRole("menuitemradio")).toHaveText(LISTED);
      await expect.poll(() => probeStarts().length).toBe(2);
      const models = (await hostCalls(page)).filter(
        (call) => call.procedure === "agentProvider.models",
      );
      expect(models.map((call) => call.answeredAt !== null)).toEqual([
        true,
        false,
      ]);
    },
    { env: fakeClaudeModels({ ...SCENARIO, silent: true }) },
  );
});

test("Effort offers only the levels of the model, a kept Max shows High on a model that stops at High, and --effort high starts, at the launch and at Resume, with the fast mode off passing no --settings", async () => {
  const platform = repo();
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await listRead(app, page);
        await choose(page, "Effort", /^Max/u);
        await chooseOlderModel(page);

        await expect(menuButton(page, "Effort")).toHaveAccessibleName(
          "Effort: High",
        );
        await menuButton(page, "Effort").click();
        await expect(page.getByRole("menuitemradio")).toHaveText([
          "Low",
          "Medium",
          "HighDefault",
        ]);
        await page.keyboard.press("Escape");
        await expect(fastModeToggle(page)).toHaveAttribute(
          "aria-pressed",
          "false",
        );
        await addGitRepository(app, page, platform.root);
        await submitSession(page, PROMPT);

        const start = await nextClaudeStart(0);
        expect(argumentAfter(start.args, "--model")).toBe("claude-opus-4-8");
        expect(argumentAfter(start.args, "--effort")).toBe("high");
        expect(claudeSettings(start.args)).not.toHaveProperty("fastMode");
      },
      { env: fakeClaudeModels(SCENARIO), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await wakeSession(page);

        const resumed = await nextClaudeStart(1);
        expect(resumed.args[0]).toBe("--resume");
        expect(argumentAfter(resumed.args, "--effort")).toBe("high");
        expect(claudeSettings(resumed.args)).not.toHaveProperty("fastMode");
      },
      { env: fakeClaudeModels(SCENARIO), home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("New session offers the levels and the fast mode of the model it picks, and starts with them", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listRead(app, page);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);
      await nextClaudeStart(0);

      await page
        .getByRole("tree", { name: "Tasks" })
        .getByRole("treeitem", { level: 2, name: "New session" })
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: "New session" }).first(),
      ).toBeVisible();
      await choose(page, "Effort", /^Max/u);
      await chooseOlderModel(page);

      await expect(menuButton(page, "Effort")).toHaveAccessibleName(
        "Effort: High",
      );
      await menuButton(page, "Effort").click();
      await expect(page.getByRole("menuitemradio")).toHaveText([
        "Low",
        "Medium",
        "HighDefault",
      ]);
      await page.keyboard.press("Escape");
      await fastModeToggle(page).click();
      await expect(fastModeToggle(page)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(fastModeToggle(page)).toHaveText("Fast");
      await choose(page, "Model", /^Haiku/u);
      await expect(menuButton(page, "Effort")).toHaveCount(0);
      await expect(fastModeToggle(page)).toHaveCount(0);
      await chooseOlderModel(page);
      await submitSession(page, "Add a test");

      const start = await nextClaudeStart(1);
      expect(start.args[0]).toBe("--session-id");
      expect(argumentAfter(start.args, "--model")).toBe("claude-opus-4-8");
      expect(argumentAfter(start.args, "--effort")).toBe("high");
      expect(claudeSettings(start.args)).toMatchObject({ fastMode: true });
    },
    { env: fakeClaudeModels(SCENARIO) },
  );
});

test("Effort is gone for a model with no levels, and no --effort starts", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listRead(app, page);
      await choose(page, "Model", /^Haiku/u);

      await expect(menuButton(page, "Effort")).toHaveCount(0);
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);

      const start = await nextClaudeStart(0);
      expect(argumentAfter(start.args, "--model")).toBe("haiku");
      expect(start.args).not.toContain("--effort");
    },
    { env: fakeClaudeModels(SCENARIO) },
  );
});

test("the fast mode toggle shows only for a model that supports it, and off it passes no fast mode", async () => {
  const platform = repo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await listRead(app, page);

      await expect(fastModeToggle(page)).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(fastModeToggle(page)).toHaveText("Fast");
      await choose(page, "Model", /^Sonnet/u);
      await expect(fastModeToggle(page)).toHaveCount(0);
      await chooseOlderModel(page);
      await expect(fastModeToggle(page)).toBeVisible();
      await addGitRepository(app, page, platform.root);
      await submitSession(page, PROMPT);

      const start = await nextClaudeStart(0);
      expect(claudeSettings(start.args)).not.toHaveProperty("fastMode");
    },
    { env: fakeClaudeModels(SCENARIO) },
  );
});

test("the fast mode turned on passes one --settings at the launch and at Resume, and stays on after a relaunch", async () => {
  const platform = repo();
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await listRead(app, page);
        await fastModeToggle(page).click();
        await expect(fastModeToggle(page)).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect(fastModeToggle(page)).toHaveText("Fast");
        await addGitRepository(app, page, platform.root);
        await submitSession(page, PROMPT);

        const start = await nextClaudeStart(0);
        expect(start.args.filter((arg) => arg === "--settings")).toHaveLength(
          1,
        );
        expect(claudeSettings(start.args)).toMatchObject({ fastMode: true });
      },
      { env: fakeClaudeModels(SCENARIO), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await wakeSession(page);

        const resumed = await nextClaudeStart(1);
        expect(resumed.args[0]).toBe("--resume");
        expect(claudeSettings(resumed.args)).toMatchObject({
          fastMode: true,
        });
        await listRead(app, page);
        await expect(fastModeToggle(page)).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      },
      { env: fakeClaudeModels(SCENARIO), home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("a kept model missing from the last list is refused before the launch: a note, and Launch and ⌘↵ start nothing", async () => {
  const platform = repo();
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await listRead(app, page);
      await chooseOlderModel(page);
    },
    { env: fakeClaudeModels(SCENARIO) },
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await openNewTask(app, page);
      await addGitRepository(app, page, platform.root);
      await prompt(page).fill(PROMPT);

      await expect(page.getByRole("alert")).toHaveText(NOT_OFFERED);
      await expect(menuButton(page, "Model")).toHaveAccessibleName(
        "Model: claude-opus-4-8",
      );
      await page.keyboard.press("ControlOrMeta+Enter");
      await page.getByRole("button", { name: /^Launch/u }).click();

      await expect(prompt(page)).toHaveValue(PROMPT);
      expect(claudeStarts()).toEqual([]);
    },
    { env: fakeClaudeModels(WITHOUT_LEGACY) },
  );
});

test("Resume of a session whose model is gone shows why, and a Claude Code too old to list its models refuses nothing", async () => {
  const platform = repo();
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await listRead(app, page);
        await chooseOlderModel(page);
        await addGitRepository(app, page, platform.root);
        await submitSession(page, PROMPT);
        await nextClaudeStart(0);
      },
      { env: fakeClaudeModels(SCENARIO), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect
          .poll(() => keptValues(userData))
          .not.toContain("claude-opus-4-8");
        await wakeSession(page);

        await expect(page.getByText(NOT_OFFERED)).toBeVisible();
        expect(claudeStarts()).toHaveLength(1);
      },
      { env: fakeClaudeModels(WITHOUT_LEGACY), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect.poll(() => keptValues(userData)).toBeNull();
        expect(probeStarts()).toHaveLength(3);
        await wakeSession(page);

        const resumed = await nextClaudeStart(1);
        expect(resumed.args[0]).toBe("--resume");
        expect(argumentAfter(resumed.args, "--model")).toBe("claude-opus-4-8");
      },
      { env: fakeClaudeModels(null), home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

function keptValues(userData: string): string[] | null {
  const file = join(userData, "claude-models.json");
  if (!existsSync(file)) {
    return null;
  }
  const kept = JSON.parse(readFileSync(file, "utf8")) as {
    models: { value: string }[];
  };
  return kept.models.map((model) => model.value);
}

async function wakeSession(page: Page): Promise<void> {
  await showTaskView(page, PROMPT);
  await sessionRow(page, `${PROMPT}, off`).click();
}
