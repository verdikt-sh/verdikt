import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { openDocument } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  copiedFromMenu,
  copyButton,
  reader,
  tab,
  writeTaskDocument,
} from "./reader-screen.js";
import {
  ADDRESS,
  connectedApp,
  docLink,
  followLink,
  publicScheme,
} from "./server-screen.js";
import { leaveSettings } from "./sync-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const FAKE_TEAM = { VERDIKT_FAKE_TEAM: "60" };

const PLAN = "# Plan\n\nShip **it**.\n\n```mermaid\ngraph TD\n  A --> B\n```\n";

test.afterEach(() => {
  cleanCreatedTasks();
});

function toasts(page: Page): Locator {
  return page.locator("[data-sonner-toast]");
}

function clipboardText(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

function clipboardHtml(app: ElectronApplication): Promise<string> {
  return app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read();
    const item = items.find((entry) => entry.types.includes("text/html"));
    return item === undefined ? "" : (await item.getType("text/html")).text();
  });
}

async function follow(
  app: ElectronApplication,
  shown: Page,
  link: { taskId: string; path: string },
): Promise<void> {
  expect(
    await followLink(
      app,
      docLink({ scheme: await publicScheme(app), ...link }),
    ),
  ).toBe(true);
  await expect(tab(shown, basename(link.path))).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

function withServer(
  use: (app: ElectronApplication, page: Page) => Promise<void>,
  env: Record<string, string> = {},
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await use(app, await connectedApp(app, "light"));
    },
    { env: { ...server.env, ...FAKE_TEAM, ...env } },
  );
}

function expectFile(path: string, text: string): void {
  expect(existsSync(path)).toBe(true);
  expect(readFileSync(path, "utf8")).toBe(text);
}

async function copiedByShortcut(
  app: ElectronApplication,
  page: Page,
  id: "copy-contents" | "copy-path",
): Promise<string> {
  await app.evaluate(({ clipboard }) => {
    clipboard.clear();
  });
  await sendKeys(app, shortcut(id));
  await expect(copyButton(page).locator("svg.lucide-check")).toBeVisible();
  await expect.poll(() => clipboardText(app)).not.toBe("");
  return await clipboardText(app);
}

const COPY_CONTENTS_KEYS =
  process.platform === "darwin" ? "⇧⌘C" : "Ctrl+Alt+Shift+C";
const COPY_PATH_KEYS = process.platform === "darwin" ? "⌥⌘C" : "Ctrl+Alt+C";

test.describe("copying a document", () => {
  test("of mine while connected offers its contents, its path and its link in one menu, each copied without a toast", async () => {
    await withServer(async (app, shown) => {
      await leaveSettings(shown);
      const created = await createTask(app, shown, "Write a plan");
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      const path = `.verdikt/tasks/${basename(created.taskFolder)}/plan.md`;
      await follow(app, shown, { taskId: created.taskId, path });

      await copyButton(shown).click();
      const menu = shown.getByRole("menu");
      await expect(menu.getByRole("menuitem")).toHaveText([
        `Copy contents${COPY_CONTENTS_KEYS}`,
        `Copy path${COPY_PATH_KEYS}`,
        "Copy link",
      ]);
      await expect(menu.getByRole("separator")).toHaveCount(1);
      await shown.keyboard.press("Escape");
      await expect(menu).toBeHidden();

      const link = await copiedFromMenu(app, shown, "Copy link");
      const absolute = await copiedFromMenu(app, shown, "Copy path");
      const contents = await copiedFromMenu(app, shown, "Copy contents");
      const html = await clipboardHtml(app);

      expect(link).toBe(`${ADDRESS}/d/${created.taskId}/${path}`);
      expect(absolute.endsWith(`/${path}`)).toBe(true);
      expectFile(absolute, PLAN);
      expect(contents).toBe(PLAN);
      expect(html).toContain("<h1>Plan</h1>");
      expect(html).toContain("<strong>it</strong>");
      expect(html).toContain('<code class="language-mermaid">graph TD');
      await expect(toasts(shown)).toHaveCount(0);
      await expect(copyButton(shown)).toBeFocused();
      await expect(copyButton(shown).locator("svg.lucide-copy")).toBeVisible();
    }, fakeClaude());
  });

  test("of mine in solo copies its contents with ⇧⌘C and its path with ⌥⌘C, and names no link", async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const shown = await app.firstWindow();
        const created = await createTask(app, shown, "Write a plan");
        writeTaskDocument(created.taskFolder, "plan.md", PLAN);
        await openDocument(shown, "plan.md");
        await reader(shown, "plan.md").focus();

        const contents = await copiedByShortcut(app, shown, "copy-contents");
        await expect(
          copyButton(shown).locator("svg.lucide-copy"),
        ).toBeVisible();
        const absolute = await copiedByShortcut(app, shown, "copy-path");

        expect(contents).toBe(PLAN);
        expect(absolute.startsWith(created.worktree)).toBe(true);
        expectFile(absolute, PLAN);
        await expect(toasts(shown)).toHaveCount(0);
        await copyButton(shown).click();
        await expect(shown.getByRole("menu").getByRole("menuitem")).toHaveText([
          `Copy contents${COPY_CONTENTS_KEYS}`,
          `Copy path${COPY_PATH_KEYS}`,
        ]);
        await expect(
          shown.getByRole("menu").getByRole("separator"),
        ).toHaveCount(0);
        await expect(shown.getByText("Copy link", { exact: true })).toHaveCount(
          0,
        );
      },
      { env: fakeClaude() },
    );
  });
});
