import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { installArgumentProbe } from "./fake-open.js";
import { boxOf } from "./file-drop.js";
import { sendKeys, shortcut } from "./key-events.js";
import { PACKAGED_TAG, withApp } from "./launch-app.js";
import { fakeClaude, heading, scanBothThemes } from "./new-task-screen.js";
import {
  copyControl,
  foundFiles,
  openAddFile,
  reader,
  searchFiles,
  tab,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
  writeWorktreeFile,
} from "./reader-screen.js";
import { taskRow } from "./session-status-screen.js";

const WINDOW = { width: 1440, height: 900 };

const EDITOR_NAME = "Harmless";

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

const ROUTER = Array.from(
  { length: 40 },
  (_, index) => `export const line${index + 1} = ${index + 1};`,
).join("\n");

const PLAN = `# The plan

The limit lives in \`src/api/router.ts:12-30\`, and \`src/api/gone.ts:3\` was removed.
`;

const GUIDE = "# Guide\n\nHow the worktree is laid out.\n";

test.afterEach(() => {
  cleanCreatedTasks();
});

async function sized(page: Page): Promise<void> {
  await page.setViewportSize(WINDOW);
}

function search(page: Page): Record<string, string> {
  return Object.fromEntries(new URL(page.url()).searchParams);
}

async function pressSettings(app: ElectronApplication): Promise<void> {
  await sendKeys(app, shortcut("settings"));
}

async function makeHarmlessEditorTheDefault(
  app: ElectronApplication,
  page: Page,
  line: string,
): Promise<void> {
  await expect(heading(page)).toBeVisible();
  await expect(async () => {
    await pressSettings(app);
    await expect(page).toHaveURL(/settings\//, { timeout: 1000 });
  }).toPass();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Default editor" })
    .click();
  const list = page.getByRole("list", { name: "Open in" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  await page.getByRole("button", { name: "Add a custom command" }).click();
  await page.getByLabel("Name", { exact: true }).fill(EDITOR_NAME);
  await page.getByLabel("Command", { exact: true }).fill(line);
  await page.getByLabel("Command", { exact: true }).press("Enter");
  const handle = page.getByRole("button", {
    name: `Move ${EDITOR_NAME}`,
    exact: true,
  });
  await expect(handle).toBeVisible();
  await handle.focus();
  const moves = list.getByRole("button", { name: /^Move / });
  const count = await moves.count();
  for (let step = 0; step < count; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect(moves.first()).toHaveAccessibleName(`Move ${EDITOR_NAME}`);
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/settings\//);
}

test("the + finds a file of the worktree by a fuzzy name with the arrows and Enter, and a .ts opens read only", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { worktree, taskFolder } = await createTask(
        app,
        page,
        "Find a file",
      );
      writeWorktreeFile(worktree, "src/api/rate-limit.ts", ROUTER);
      writeWorktreeFile(worktree, "src/api/router.ts", ROUTER);
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();

      const popover = await openAddFile(page);
      await searchFiles(popover).fill("rtlim");
      const found = foundFiles(popover);
      await expect(found.getByRole("option").first()).toContainText(
        "rate-limit.ts",
      );
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      await expect(found.getByRole("option").first()).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.keyboard.press("Enter");

      await expect(popover).toBeHidden();
      await expect(tab(page, "rate-limit.ts")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(reader(page, "rate-limit.ts, source")).toContainText(
        "export const line1 = 1;",
      );
      await expect(copyControl(page, "Copy path")).toHaveAccessibleName(
        "Copy path src/api/rate-limit.ts",
      );
      expect(search(page)).toMatchObject({ doc: "src/api/rate-limit.ts" });
    },
    { env: fakeClaude() },
  );
});

test("the search typed in the panel comes back with its task, and stays out of the other one", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { repo } = await createTask(app, page, "First task");
      const { worktree } = await createTask(app, page, "Find a file", {
        repo,
      });
      writeWorktreeFile(worktree, "src/api/rate-limit.ts", ROUTER);
      const field = searchFiles(taskPanel(page));
      await field.fill("rtlim");
      await expect(
        foundFiles(taskPanel(page)).getByRole("option").first(),
      ).toContainText("rate-limit.ts");

      await taskRow(page, "First task").click();
      await expect(searchFiles(taskPanel(page))).toHaveValue("");
      await taskRow(page, "Find a file").click();
      await expect(field).toHaveValue("rtlim");
      await expect(
        foundFiles(taskPanel(page)).getByRole("option").first(),
      ).toContainText("rate-limit.ts");
    },
    { env: fakeClaude() },
  );
});

test("the + of a task that is off finds the files of its worktree, as when it is on", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskId, worktree, taskFolder } = await createTask(
        app,
        page,
        "Find a file",
      );
      writeWorktreeFile(worktree, "package.json", "{}\n");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await page
        .getByRole("banner")
        .getByRole("link", { name: "Find a file", exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
      const plan = page
        .getByRole("list", { name: "Documents" })
        .getByRole("listitem")
        .filter({ hasText: "The plan" })
        .getByRole("link");
      await expect(plan).toBeVisible();
      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Turn on", exact: true }),
      ).toBeVisible();
      await page.reload();

      await plan.click();
      await expect(reader(page, "plan.md")).toBeVisible();
      const popover = await openAddFile(page);
      await searchFiles(popover).fill("package.json");

      await expect(
        foundFiles(popover).getByRole("option").first(),
      ).toContainText("package.json");
      await expect(popover.getByText(/^No file name matches/u)).toBeHidden();
    },
    { env: fakeClaude() },
  );
});

test("a .png goes to the default editor, and opens no tab", async () => {
  const probe = installArgumentProbe(test.info().outputPath("probe"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      await makeHarmlessEditorTheDefault(
        app,
        page,
        `/bin/sh '${probe.script}' {path}`,
      );
      const { worktree } = await createTask(app, page, "Open a picture");
      writeWorktreeFile(worktree, "src/ui/logo.png", PNG);
      await expect(taskPanel(page).getByText(/No documents yet/)).toBeVisible();

      await searchFiles(taskPanel(page)).fill("logo");
      const option = foundFiles(taskPanel(page)).getByRole("option", {
        name: /logo\.png/,
      });
      await expect(option).toContainText(`Opens in ${EDITOR_NAME}`);
      await searchFiles(taskPanel(page)).press("Enter");

      await expect
        .poll(() => probe.received()?.[0]?.endsWith("/src/ui/logo.png"))
        .toBe(true);
      expect(search(page)).not.toHaveProperty("doc");
    },
    { env: fakeClaude() },
  );
});

test("a path:12-30 link opens the file in a tab on lines 12 to 30, and a missing path stays code", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { worktree, taskFolder } = await createTask(
        app,
        page,
        "Follow a link",
      );
      writeWorktreeFile(worktree, "src/api/router.ts", ROUTER);
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      const plan = reader(page, "plan.md");

      await plan.getByRole("link", { name: "src/api/router.ts:12-30" }).click();

      await expect(tab(page, "router.ts")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(taskPanel(page).getByText("Lines 12–30")).toBeVisible();
      expect(search(page)).toMatchObject({
        doc: "src/api/router.ts",
        lines: "12-30",
      });
      await tab(page, "plan.md").click();
      await expect(plan.getByText("src/api/gone.ts:3")).toBeVisible();
      await expect(
        plan.getByRole("link", { name: "src/api/gone.ts:3" }),
      ).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test(
  "a .md of the worktree found by the search opens rendered, in the worktree, and the search passes axe in both themes",
  { tag: PACKAGED_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await sized(page);
        const { worktree } = await createTask(app, page, "Read the guide");
        writeWorktreeFile(worktree, "docs/guide.md", GUIDE);
        await expect(
          taskPanel(page).getByText(/No documents yet/),
        ).toBeVisible();
        await searchFiles(taskPanel(page)).click();
        await expect(
          taskPanel(page).getByText(
            /Type to search the \d+ files? of the worktree/,
          ),
        ).toBeVisible();

        await searchFiles(taskPanel(page)).fill("gide");
        await expect(
          foundFiles(taskPanel(page)).getByRole("option", {
            name: "guide.md docs",
            exact: true,
          }),
        ).toHaveAttribute("aria-selected", "true");
        await scanBothThemes(page);
        await searchFiles(taskPanel(page)).press("Enter");

        await expect(
          reader(page, "guide.md").getByRole("heading", { name: "Guide" }),
        ).toBeVisible();
        await expect(copyControl(page, "Copy path")).toHaveAccessibleName(
          /guide\.md$/u,
        );
        await openAddFile(page);
        await scanBothThemes(page);
      },
      { env: fakeClaude() },
    );
  },
);

test("the + fits a short list under its button, stops at its cap with the list scrolling inside, and keeps its top while searching", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { taskFolder } = await createTask(app, page, "Size the files");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();
      const button = taskPanel(page).getByRole("button", {
        name: "Open a file",
      });

      const short = await openAddFile(page);
      const below = (await button.boundingBox())?.y ?? 0;
      const fitted = await boxOf(short);
      expect(fitted.height).toBeLessThan(300);
      expect(fitted.y).toBeGreaterThan(below);
      await searchFiles(short).fill("no such file anywhere");
      await expect(short.getByText(/^No file name matches/u)).toBeVisible();
      expect((await boxOf(short)).y).toBe(fitted.y);
      await page.keyboard.press("Escape");
      await expect(short).toBeHidden();

      for (let index = 1; index <= 40; index += 1) {
        writeTaskDocument(taskFolder, `note-${String(index)}.md`, "# Note\n");
      }
      const long = await openAddFile(page);
      await expect
        .poll(async () => (await long.boundingBox())?.height)
        .toBe(440);
      expect((await boxOf(long)).y).toBe(fitted.y);
      const scrolls = await long
        .getByRole("list", { name: "Artifacts" })
        .evaluate((list) => {
          const scroller = list.parentElement;
          return (
            scroller !== null && scroller.scrollHeight > scroller.clientHeight
          );
        });
      expect(scrolls).toBe(true);
    },
    { env: fakeClaude() },
  );
});

test("the + is as tall as its 3 artifacts, and a long name truncates before its age and inside the popover", async () => {
  const long =
    "0012-trust-the-ranking-of-the-ad-server-for-the-serving-order.md";
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sized(page);
      const { worktree, taskFolder } = await createTask(
        app,
        page,
        "Fit the files",
      );
      writeWorktreeFile(
        worktree,
        `docs/adr/0038-${long.slice(5)}`,
        "# Decision\n",
      );
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n");
      writeTaskDocument(taskFolder, long, "# Trust\n");
      await taskDocumentRow(page, "plan.md").getByRole("link").click();
      await expect(reader(page, "plan.md")).toBeVisible();

      const popover = await openAddFile(page);
      const artifacts = popover.getByRole("list", { name: "Artifacts" });
      await expect(artifacts.getByRole("listitem")).toHaveCount(3);
      const box = await boxOf(popover);
      const footer = await boxOf(popover.getByText(/^Type to search the/u));
      expect(box.y + box.height - (footer.y + footer.height)).toBeLessThan(16);
      const row = artifacts.getByRole("listitem").filter({ hasText: "0012" });
      const name = await boxOf(row.getByText(long));
      const age = await boxOf(row.getByText("now", { exact: true }));
      expect(name.x + name.width).toBeLessThanOrEqual(age.x);
      await expect(row.locator(`[title$="/${long}"]`)).toHaveCount(1);

      await searchFiles(popover).fill("0038");
      const found = foundFiles(popover).getByRole("option").first();
      await expect(found).toContainText("0038");
      const option = await boxOf(found);
      expect(option.x + option.width).toBeLessThanOrEqual(box.x + box.width);
      const shown = await found.evaluate((element) => {
        const label = element.querySelector(".truncate");
        return label === null
          ? null
          : label.getBoundingClientRect().right -
              element.getBoundingClientRect().right;
      });
      expect(shown).not.toBeNull();
      expect(shown ?? 1).toBeLessThanOrEqual(0);
    },
    { env: fakeClaude() },
  );
});
