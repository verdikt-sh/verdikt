import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, openTaskShell } from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import { type FakeOpen, installFakeOpen } from "./fake-open.js";
import { withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import { reader } from "./reader-screen.js";
import { taskShell } from "./script-tasks.js";
import {
  clickHoveredLink,
  hoverLink,
  linkCard,
  linkUnderMouse,
  OPENING_MODIFIER,
} from "./terminal-links.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const MOUSE_REPORT = "[<0;";
const NOTHING_OPENED_MS = 500;
const SHOWS_IN_READER = /(⌘|Ctrl)\s*click\s*shows it in the reader/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

function startOf(text: string): RegExp {
  return new RegExp(
    `^${text.replaceAll(/[.*+?^${}()|[\]\\/]/gu, "\\$&")}`,
    "u",
  );
}

function toast(page: Page, text: string | RegExp): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function withTaskShell(
  use: (
    page: Page,
    opened: { worktree: string; fake: FakeOpen },
  ) => Promise<void>,
): Promise<void> {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  const claude = test.info().outputPath("fake-claude");
  mkdirSync(claude, { recursive: true });
  const shell = fakeShellEnv(
    installFakeClaude(claude, test.info().outputPath("agents.ndjson")),
    "echo",
  );
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const { worktree } = await openTaskShell(app, page);
      await use(page, { worktree, fake });
    },
    { env: { ...fake.env, ...shell } },
  );
}

async function printed(page: Page, text: string): Promise<void> {
  await page.keyboard.type(`plain ${text}`);
  await page.keyboard.press("Enter");
  await expectTerminalText(page, text);
}

function openedFile(fake: FakeOpen, call: number): string {
  const file = fake.calls()[call]?.at(-1);
  return file === undefined ? "" : realpathSync(file);
}

test("shows a path of the worktree the program prints in the reader on a ⌘-click only, whatever its line suffix, keeps the terminal focused, and leaves a file the reader cannot show to the editor", async () => {
  await withTaskShell(async (page, { worktree, fake }) => {
    mkdirSync(join(worktree, "src"), { recursive: true });
    writeFileSync(join(worktree, "src", "a.ts"), "export const a = 1;\n");
    writeFileSync(join(worktree, "src", "b.ts"), "export const b = 2;\n");
    const picture = join(worktree, "src", "shot.png");
    writeFileSync(picture, "");

    await printed(page, "src/a.ts:12:5");
    await hoverLink(page, startOf("src/a.ts:12:5"));
    await expect(linkCard(page)).toContainText("src/a.ts:12:5");
    await expect(linkCard(page)).toContainText(SHOWS_IN_READER);
    await clickHoveredLink(page);
    await page.waitForTimeout(NOTHING_OPENED_MS);
    await expect(reader(page, "a.ts, source")).toHaveCount(0);

    await clickHoveredLink(page, OPENING_MODIFIER);
    await expect(reader(page, "a.ts, source")).toBeVisible();
    await expect(
      taskShell(page).locator(".xterm-helper-textarea"),
    ).toBeFocused();

    await printed(page, "src/b.ts(12,5)");
    await hoverLink(page, startOf("src/b.ts(12,5)"));
    await clickHoveredLink(page, OPENING_MODIFIER);
    await expect(reader(page, "b.ts, source")).toBeVisible();

    await printed(page, `${worktree}/src/./a.ts`);
    await hoverLink(page, startOf(worktree.slice(0, 12)));
    await expect(linkCard(page)).toContainText(SHOWS_IN_READER);
    await clickHoveredLink(page, OPENING_MODIFIER);
    await expect(reader(page, "a.ts, source")).toBeVisible();
    expect(fake.calls()).toEqual([]);

    await printed(page, "src/shot.png");
    await hoverLink(page, startOf("src/shot.png"));
    await clickHoveredLink(page, OPENING_MODIFIER);
    await expect.poll(() => fake.calls().length).toBe(1);
    expect(openedFile(fake, 0)).toBe(realpathSync(picture));
  });
});

test("keeps the ⌘-click on a path from a program that reports the mouse, and still gives it a plain click", async () => {
  await withTaskShell(async (page, { worktree }) => {
    mkdirSync(join(worktree, "src"), { recursive: true });
    writeFileSync(join(worktree, "src", "a.ts"), "export const a = 1;\n");
    await page.keyboard.type("mouse-reports");
    await page.keyboard.press("Enter");
    await expectTerminalText(page, "mouse:on");
    await printed(page, "src/a.ts");
    await hoverLink(page, startOf("src/a.ts"));

    await clickHoveredLink(page, OPENING_MODIFIER);

    await expect(reader(page, "a.ts, source")).toBeVisible();
    await expect(
      taskShell(page).locator(".xterm-helper-textarea"),
    ).toBeFocused();
    await page.waitForTimeout(NOTHING_OPENED_MS);
    await expect(terminalScreen(page)).not.toContainText(MOUSE_REPORT);

    await hoverLink(page, startOf("src/a.ts"));
    await clickHoveredLink(page);

    await expect(terminalScreen(page)).toContainText(MOUSE_REPORT);
  });
});

test("says a path the program prints is not in this task when no such file is there, and leaves a path outside the worktree as text", async () => {
  await withTaskShell(async (page, { fake }) => {
    await printed(page, "/etc/hosts");
    await hoverLink(page, startOf("/etc/hosts"));
    await page.waitForTimeout(NOTHING_OPENED_MS);
    await expect(linkCard(page)).toBeHidden();
    await expect(linkUnderMouse(page)).toHaveCount(0);
    await clickHoveredLink(page, OPENING_MODIFIER);

    await printed(page, "src/missing.ts");
    await hoverLink(page, startOf("src/missing.ts"));
    await expect(linkCard(page)).toContainText("src/missing.ts");
    await expect(linkUnderMouse(page)).toHaveCount(1);
    await clickHoveredLink(page, OPENING_MODIFIER);

    await expect(
      toast(page, "src/missing.ts is not in this task"),
    ).toBeVisible();
    await page.waitForTimeout(NOTHING_OPENED_MS);
    expect(fake.calls()).toEqual([]);
  });
});
