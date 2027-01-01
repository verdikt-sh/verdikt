import { randomUUID } from "node:crypto";
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { git } from "./git-repo.js";
import { PACKAGED_TAG, type TestHome, withApp } from "./launch-app.js";
import { seedRepo } from "./seed-tasks.js";
import { reopenApp } from "./server-screen.js";
import {
  daysAgo,
  type StoredTaskInput,
  storedWorktree,
  storeTaskFiles,
} from "./stored-files.js";

const STORAGE_URL = "verdikt-app://app/settings/storage";
const BROWSE_URL = `${STORAGE_URL}/browse`;

const MEGABYTE = 1_000_000;

const LIMITER: StoredTaskInput = {
  id: randomUUID(),
  title: "Add rate limiting",
  touchedAt: daysAgo(10),
  tracked: { "src/limiter.ts": 2_000 },
  untracked: { "notes.txt": 1_000 },
  ignored: {
    "node_modules/left-pad/index.js": 3 * MEGABYTE,
    "apps/web/node_modules/tiny/index.js": MEGABYTE,
    "dist/bundle.js": 2 * MEGABYTE,
    ".env": 40,
  },
};

const DARK_MODE: StoredTaskInput = {
  id: randomUUID(),
  title: "Widget dark mode",
  repoName: "widget",
  ignored: { "node_modules/tokens/index.js": 5 * MEGABYTE },
};

const OLD_CARD: StoredTaskInput = {
  id: randomUUID(),
  title: "Rate card export",
  archivedAt: daysAgo(60),
  touchedAt: daysAgo(60),
  runCode: MEGABYTE,
};

const TASKS = [LIMITER, DARK_MODE, OLD_CARD];

const homes: string[] = [];

test.afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

type Opened = { page: Page; userData: string; home: TestHome };

async function withStorage(
  use: (opened: Opened) => Promise<void>,
  tasks: readonly StoredTaskInput[] = TASKS,
): Promise<string> {
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  homes.push(home.home);
  const seed = storeTaskFiles({ userData, home }, tasks);
  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await page.goto(STORAGE_URL);
      await expect(
        page.getByRole("heading", { name: "Your tasks" }),
      ).toBeVisible();
      await use({ page, userData, home });
    },
    { seed, home },
  );
  return userData;
}

function inAWeek(): string {
  return new Date(Date.now() + 7 * 86_400_000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
}

function plannedDeletion(page: Page): Locator {
  return kindLine(page, "Code copies of flow runs").getByText(
    new RegExp(`^Deletes .+ on ${inAWeek()} or later$`, "u"),
  );
}

function kindLine(page: Page, name: string): Locator {
  return page
    .getByRole("link", { name, exact: true })
    .locator("xpath=ancestor::div[contains(@class,'min-h-11')][1]");
}

function inWorktree(home: TestHome, path: string, task = LIMITER): boolean {
  return existsSync(join(storedWorktree(home, task), path));
}

async function choose(
  page: Page,
  { label, option }: { label: string; option: string },
): Promise<void> {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

function itemRow(page: Page, name: string | RegExp): Locator {
  return page.getByRole("row", { name });
}

function selection(page: Page): Locator {
  return page.getByRole("region", { name: "Selection" });
}

test(
  "Storage shows what each kind really holds, and a choice survives a restart",
  { tag: PACKAGED_TAG },
  async () => {
    const userData = await withStorage(async ({ page }) => {
      await expect(kindLine(page, "Files git ignores")).toContainText("11 MB");
      await expect(kindLine(page, "Code copies of flow runs")).toContainText(
        /\d+(\.\d+)? [kM]B/u,
      );
      await expect(kindLine(page, "Session events")).toContainText(
        /\d+(\.\d+)? [kM]B/u,
      );
      await expect(page.getByRole("region", { name: "Total" })).toContainText(
        /on this .+ · |on this /u,
      );
      await expectNoAccessibilityViolations(page, { electron: true });

      await choose(page, { label: "Keep Session events", option: "30 days" });
      await expect(
        page.getByRole("combobox", { name: "Keep Session events" }),
      ).toHaveText("30 days");
    });

    await withApp(userData, async (app) => {
      const page = await reopenApp(app);
      await page.goto(STORAGE_URL);
      await expect(
        page.getByRole("combobox", { name: "Keep Session events" }),
      ).toHaveText("30 days");
      await expect(
        page.getByRole("combobox", { name: "Keep Database backups" }),
      ).toHaveText("Last 3");
    });
  },
);

test("a rule that deletes waits 7 days with its files in place, a restart included, and Undo restores it", async () => {
  const refsOf = (userData: string): string =>
    git(
      seedRepo(userData, "platform"),
      "for-each-ref",
      `refs/verdikt/checkpoints/${OLD_CARD.id}`,
    );
  const keepOf = (page: Page): Locator =>
    page.getByRole("combobox", { name: "Keep Code copies of flow runs" });

  const userData = await withStorage(async ({ page }) => {
    await expect(keepOf(page)).toHaveText("Forever");
    await choose(page, {
      label: "Keep Code copies of flow runs",
      option: "Delete 30 days after archive",
    });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("This removes 1 item");
    await expect(dialog).toContainText(`before ${inAWeek()}`);
    await expect(dialog).toContainText("you can undo it until then");
    await dialog.getByRole("button", { name: /^Remove and apply/u }).click();
    await expect(plannedDeletion(page)).toBeVisible();
  });
  expect(refsOf(userData)).not.toBe("");

  await withApp(userData, async (app) => {
    const page = await reopenApp(app);
    await page.goto(STORAGE_URL);
    await expect(plannedDeletion(page)).toBeVisible();
    await expect(keepOf(page)).toHaveText("Delete 30 days after archive");
    expect(refsOf(userData)).not.toBe("");

    await page
      .getByRole("button", { name: /^Undo the deletion of code copies/u })
      .click();
    await expect(keepOf(page)).toHaveText("Forever");
    await expect(plannedDeletion(page)).toHaveCount(0);
    expect(refsOf(userData)).not.toBe("");
  });
});

test("a rule on node_modules shows what it matches, then removes only what git ignores", async () => {
  const task: StoredTaskInput = {
    ...LIMITER,
    tracked: {
      ...LIMITER.tracked,
      "fixtures/node_modules.txt": 100,
      "vendor/node_modules/patched/index.js": 100,
    },
  };
  await withStorage(
    async ({ page, home }) => {
      await page.getByRole("button", { name: "Add a rule…" }).click();
      const dialog = page.getByRole("dialog", { name: "Add a rule" });
      await dialog
        .getByRole("textbox", { name: "Name or pattern" })
        .fill("node_modules");
      const matches = dialog.getByRole("region", { name: "Matches now" });
      await expect(matches).toContainText("3 items, 9 MB");
      await expect(matches).toContainText("Add rate limiting. Leaves now.");
      await expect(dialog).toContainText("Git does not ignore 1 match");
      await expect(matches).toContainText(
        "Widget dark mode. Leaves after 7 more days without use.",
      );
      expect(inWorktree(home, "node_modules")).toBe(true);
      await dialog.getByRole("button", { name: /^Add rule/u }).click();

      await expect.poll(() => inWorktree(home, "node_modules")).toBe(false);
      await expect
        .poll(() => inWorktree(home, "apps/web/node_modules"))
        .toBe(false);
      for (const path of [
        "src/limiter.ts",
        "fixtures/node_modules.txt",
        "vendor/node_modules/patched/index.js",
        "notes.txt",
        "dist/bundle.js",
        ".env",
      ]) {
        expect(inWorktree(home, path), path).toBe(true);
      }
      expect(inWorktree(home, "node_modules", DARK_MODE)).toBe(true);
      expect(git(storedWorktree(home, LIMITER), "status", "-s")).toBe(
        "?? notes.txt",
      );
      await expect(kindLine(page, "Files git ignores")).toContainText("7 MB");
      await expect(
        page.getByText(
          "Removed from worktrees after 7 days without use. 5 MB matches now.",
        ),
      ).toBeVisible();
    },
    [task, DARK_MODE],
  );
});

test("Free up space removes what the rules match at once, whatever the days", async () => {
  await withStorage(async ({ page, home }) => {
    await page.getByRole("button", { name: "Add a rule…" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a rule" });
    await dialog.getByRole("textbox", { name: "Name or pattern" }).fill("dist");
    await choose(page, { label: "After", option: "30 days without use" });
    await expect(
      dialog.getByRole("region", { name: "Matches now" }),
    ).toContainText("1 item, 2 MB");
    await dialog.getByRole("button", { name: /^Add rule/u }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole("button", { name: /^Free up .+…$/u }).click();
    const free = page.getByRole("dialog", { name: "Free up space" });
    await expect(
      free.getByRole("checkbox", { name: /What your rules remove/u }),
    ).toBeChecked();
    expect(inWorktree(home, "dist/bundle.js")).toBe(true);
    await free.getByRole("button", { name: /^Free up/u }).click();

    await expect.poll(() => inWorktree(home, "dist")).toBe(false);
    expect(inWorktree(home, "node_modules")).toBe(true);
    expect(inWorktree(home, "notes.txt")).toBe(true);
  });
});

test("Browse filters, groups, always keeps and removes the real files", async () => {
  await withStorage(async ({ page, home }) => {
    await page.getByRole("link", { name: "Browse everything" }).click();
    await expect(page).toHaveURL(new RegExp(`^${BROWSE_URL}`, "u"));
    await page
      .getByRole("searchbox", { name: "Filter" })
      .fill("Files git ignores");
    await expect(page.getByText("5 items, 11 MB")).toBeVisible();
    await page.getByRole("radio", { name: "Task" }).click();
    await expect(itemRow(page, /^Add rate limiting/u)).toBeVisible();
    await expect(itemRow(page, /^Widget dark mode/u)).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await page.getByRole("checkbox", { name: "Select dist" }).check();
    await selection(page).getByRole("button", { name: "Always keep" }).click();
    await expect(itemRow(page, /dist/u)).toContainText("Always kept");
    await expect(
      selection(page).getByRole("button", { name: /^Remove/u }),
    ).toHaveCount(0);
    await selection(page)
      .getByRole("button", { name: "Stop always keeping" })
      .click();
    await expect(itemRow(page, /dist/u)).not.toContainText("Always kept");

    await selection(page)
      .getByRole("button", { name: /^Remove 2 MB from/u })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Removed at once, with no undo.");
    await dialog.getByRole("button", { name: /^Remove 2 MB/u }).click();

    await expect.poll(() => inWorktree(home, "dist")).toBe(false);
    await expect(itemRow(page, /dist/u)).toHaveCount(0);
    await expect(page.getByText("4 items, 9 MB")).toBeVisible();
    expect(
      statSync(join(storedWorktree(home, LIMITER), "notes.txt")).size,
    ).toBe(1_000);
  });
});

test("a worktree always kept keeps its files, and Browse says so before it stops", async () => {
  await withStorage(async ({ page, home }) => {
    await page.goto(`${BROWSE_URL}?q=add-rate-limiting`);
    await page
      .getByRole("checkbox", { name: "Select add-rate-limiting" })
      .check();
    await selection(page).getByRole("button", { name: "Always keep" }).click();
    await expect(itemRow(page, /add-rate-limiting/u)).toContainText(
      "Always kept",
    );

    await page.goto(`${BROWSE_URL}?q=Files%20git%20ignores`);
    await expect(itemRow(page, /dist/u)).toContainText("Always kept");
    await page.getByRole("checkbox", { name: "Select dist" }).check();
    await selection(page)
      .getByRole("button", { name: "Stop always keeping" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Stop always keeping?" });
    await expect(dialog).toContainText(
      "Verdikt always keeps the whole worktree of Add rate limiting, not only what you selected.",
    );
    await dialog.getByRole("button", { name: /^Stop keeping/u }).click();

    await expect(page.getByText("Always kept")).toHaveCount(0);
    expect(inWorktree(home, "dist/bundle.js")).toBe(true);
  });
});
