import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  columnButton,
  commentColumn,
  commentOnDocument,
  openDocument,
  sizeWindowKeepingDeviceScale,
} from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  commentComposer,
  commentThread,
  fullPageButton,
  lineCounter,
  openAddFile,
  reader,
  selectionBubble,
  selectPassage,
  showView,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";

type Box = { x: number; y: number; width: number; height: number };

const WINDOW = { width: 1440, height: 900 };
const PLAN = [
  "# The column",
  "",
  "The first filler paragraph sets the scene.",
  "",
  "The second filler paragraph keeps going.",
  "",
  "The third filler paragraph is nearly done.",
  "",
  "We throttle every token by key.",
  "",
  "The last paragraph says nothing.",
  "",
].join("\n");
const QUOTE_LINE = 9;
const FIRST = "throttle every token";
const SECOND = "by key";
const NOTES = ["# Notes", "", "Nothing to say yet.", ""].join("\n");
const CARD_INSET = 6;
const GAP = 8;
const NEW_QUOTE = "second filler";
const INLINE_WIDTH = 448;

test.afterEach(() => {
  cleanCreatedTasks();
});

function columnKey(page: Page): string | null {
  return new URL(page.url()).searchParams.get("cc");
}

function passageCounters(shown: Locator): Locator {
  return shown.getByRole("button", { name: /on this passage$/u });
}

function readerWidth(shown: Locator): Promise<number> {
  return shown.evaluate((element) => {
    const view = element.closest("[data-rendered-view]");
    if (view === null) throw new Error("the rendered view is not shown");
    return Math.round(view.getBoundingClientRect().width);
  });
}

function documentWidth(shown: Locator): Promise<number> {
  return shown.evaluate((element) =>
    Math.round(element.getBoundingClientRect().width),
  );
}

async function dragReaderTo(
  page: Page,
  {
    shown,
    width,
    tries = 3,
  }: { shown: Locator; width: number; tries?: number },
): Promise<void> {
  const now = await readerWidth(shown);
  if (now === width || tries === 0) {
    await expect.poll(() => readerWidth(shown)).toBe(width);
    return;
  }
  const handle = page.getByRole("separator", { name: "Resize right panel" });
  const box = await handle.boundingBox();
  if (box === null) throw new Error("the separator is not shown");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - (width - now), y + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => readerWidth(shown)).not.toBe(now);
  await dragReaderTo(page, { shown, width, tries: tries - 1 });
}

async function quoteBox(shown: Locator, quote: string): Promise<Box> {
  const box = await shown.evaluate((element, wanted) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const start = node instanceof Text ? node.data.indexOf(wanted) : -1;
      if (start !== -1) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + wanted.length);
        const { x, y, width, height } =
          range.getClientRects()[0] ?? range.getBoundingClientRect();
        return { x, y, width, height };
      }
    }
    return null;
  }, quote);
  if (box === null) throw new Error(`no passage "${quote}"`);
  return box;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("the element is not shown");
  return box;
}

function cssOf(locator: Locator): Promise<{ width: string; position: string }> {
  return locator.evaluate((element) => {
    const { width, position } = getComputedStyle(element);
    return { width, position };
  });
}

async function expectBeside(
  shown: Locator,
  { card, quote }: { card: Locator; quote: string },
): Promise<void> {
  await expect
    .poll(async () =>
      Math.abs(
        (await boxOf(card)).y - ((await quoteBox(shown, quote)).y - CARD_INSET),
      ),
    )
    .toBeLessThanOrEqual(1);
}

async function clickQuote(
  page: Page,
  { shown, quote }: { shown: Locator; quote: string },
): Promise<void> {
  const box = await quoteBox(shown, quote);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function openColumnInFullPage(
  page: Page,
  created: { taskId: string; taskFolder: string },
): Promise<Locator> {
  const shown = await openCommentedPlan(page, created);
  await fullPageButton(page).click();
  await columnButton(page).click();
  await expect(commentColumn(page)).toBeVisible();
  return shown;
}

async function openCommentedPlan(
  page: Page,
  { taskId, taskFolder }: { taskId: string; taskFolder: string },
): Promise<Locator> {
  writeTaskDocument(taskFolder, "plan.md", PLAN);
  await commentOnDocument(page, {
    taskId,
    name: "plan.md",
    quotes: [FIRST, SECOND],
  });
  const shown = await openDocument(page, "plan.md");
  await expect(
    shown.getByRole("button", { name: "2 comments on this passage" }),
  ).toBeVisible();
  return shown;
}

test("the column button shows from a 720 px reader, turns the column on in the URL, and narrowing or Source gives the comments back to the document", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Open the column");
      const shown = await openCommentedPlan(page, created);
      await expect(columnButton(page)).toHaveCount(0);

      await dragReaderTo(page, { shown, width: 720 });
      await expect(columnButton(page)).toBeVisible();
      await dragReaderTo(page, { shown, width: 719 });
      await expect(columnButton(page)).toHaveCount(0);
      await dragReaderTo(page, { shown, width: 720 });
      await expect(columnButton(page)).toHaveAttribute("aria-pressed", "false");

      await columnButton(page).click();

      await expect.poll(() => columnKey(page)).toBe("1");
      await expect(columnButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(passageCounters(shown)).toHaveCount(0);
      await expect(commentColumn(page)).toBeVisible();
      expect(
        await cssOf(taskPanel(page).locator("[data-comment-host]")),
      ).toEqual({ width: "300px", position: "absolute" });
      const card = commentColumn(page).locator("[data-column-card]").first();
      await expect(card).toBeVisible();
      expect((await cssOf(card)).width).toBe("288px");

      await page
        .getByRole("separator", { name: "Resize right panel" })
        .dblclick();
      await expect.poll(() => readerWidth(shown)).toBeLessThan(720);
      await expect(commentColumn(page)).toHaveCount(0);
      await expect(columnButton(page)).toHaveCount(0);
      await expect(
        shown.getByRole("button", { name: "2 comments on this passage" }),
      ).toBeVisible();
      expect(columnKey(page)).toBe("1");

      await dragReaderTo(page, { shown, width: 720 });
      await expect(commentColumn(page)).toBeVisible();
      await showView(page, "Source");
      await expect(commentColumn(page)).toHaveCount(0);
      await expect(columnButton(page)).toHaveCount(0);
      await expect(lineCounter(page, QUOTE_LINE)).toBeVisible();
      expect(columnKey(page)).toBe("1");
    },
    { env: fakeClaude() },
  );
});

test("in full page, a thread chosen by its highlight opens beside its quote and pushes its neighbour, and a click in the text or Escape closes it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Align the column");
      const shown = await openCommentedPlan(page, created);
      await fullPageButton(page).click();
      await columnButton(page).click();
      await expect(commentColumn(page)).toBeVisible();
      const openCards = commentColumn(page).locator(
        '[data-column-card][data-state="open"]',
      );

      const quote = await quoteBox(shown, FIRST);
      await page.mouse.click(
        quote.x + quote.width / 2,
        quote.y + quote.height / 2,
      );

      const first = commentThread(page, FIRST);
      const second = commentThread(page, SECOND);
      await expect(first).toHaveAttribute("aria-current", "true");
      await expect
        .poll(async () =>
          Math.abs(
            (await boxOf(first)).y -
              ((await quoteBox(shown, FIRST)).y - CARD_INSET),
          ),
        )
        .toBeLessThanOrEqual(1);
      await expect
        .poll(async () => {
          const above = await boxOf(first);
          const below = await boxOf(second);
          return Math.abs(below.y - (above.y + above.height + GAP));
        })
        .toBeLessThanOrEqual(1);

      const blank = await boxOf(
        shown.locator("[data-block]").filter({ hasText: "The last paragraph" }),
      );
      await page.mouse.click(
        blank.x + blank.width - 4,
        blank.y + blank.height / 2,
      );
      await expect(openCards).toHaveCount(0);

      const again = await quoteBox(shown, FIRST);
      await page.mouse.click(
        again.x + again.width / 2,
        again.y + again.height / 2,
      );
      await expect(openCards).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(openCards).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("the column stays on for another document of the task", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Keep the column");
      writeTaskDocument(created.taskFolder, "notes.md", NOTES);
      await openCommentedPlan(page, created);
      await fullPageButton(page).click();
      await columnButton(page).click();
      await expect(commentColumn(page)).toBeVisible();

      const popover = await openAddFile(page);
      await popover
        .getByRole("list", { name: "Artifacts" })
        .getByRole("link", { name: "notes.md" })
        .click();

      await expect(
        reader(page, "notes.md").locator("[data-block] h1"),
      ).toBeVisible();
      await expect(columnButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(commentColumn(page)).toBeVisible();
      expect(columnKey(page)).toBe("1");
    },
    { env: fakeClaude() },
  );
});

test("Comment opens the composer in the column beside its quote, the other cards staying, and the new thread stays beside its passage", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Compose in the column");
      const shown = await openColumnInFullPage(page, created);

      await selectPassage(page, {
        scope: shown.locator("[data-block]").filter({ hasText: NEW_QUOTE }),
        from: "second",
        to: "filler",
      });
      await selectionBubble(page).click();

      const composer = commentColumn(page).getByRole("group", {
        name: "New comment",
      });
      await expect(
        composer.getByRole("textbox", { name: "Comment" }),
      ).toBeFocused();
      await expectBeside(shown, { card: composer, quote: NEW_QUOTE });
      await expect(commentThread(page, FIRST)).toBeVisible();
      await expect(commentThread(page, SECOND)).toBeVisible();

      await page.keyboard.type("Too vague?");
      await page.keyboard.press("Meta+Enter");

      await expect(commentComposer(page)).toHaveCount(0);
      const madeThread = commentColumn(page).getByRole("article", {
        name: `Comment thread on "${NEW_QUOTE}"`,
      });
      await expect(madeThread).toBeVisible();
      await expectBeside(shown, { card: madeThread, quote: NEW_QUOTE });
    },
    { env: fakeClaude() },
  );
});

test("the column header counts the threads and copies them all for the agent", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Copy from the column");
      await openColumnInFullPage(page, created);

      await expect(
        commentColumn(page).getByText("Comments", { exact: true }),
      ).toBeVisible();
      await expect(
        commentColumn(page).getByText("2", { exact: true }),
      ).toBeVisible();
      await commentColumn(page)
        .getByRole("button", { name: "Copy all for agent" })
        .click();

      await expect(
        page.locator("[data-sonner-toast]").filter({
          hasText: "Copied for your agent",
        }),
      ).toBeVisible();
      const copied = await app.evaluate(({ clipboard }) =>
        clipboard.readText(),
      );
      expect(copied).toMatch(/^2 comments on /u);
    },
    { env: fakeClaude() },
  );
});

test("Resolve in the column moves the thread to Resolved, Undo brings its card back in place, and Reopen brings it back selected", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Resolve in the column");
      const shown = await openColumnInFullPage(page, created);
      const first = commentThread(page, FIRST);
      const resolvedToggle = commentColumn(page).getByRole("button", {
        name: "Resolved 1",
      });
      await expect(first).toBeVisible();
      const before = (await boxOf(first)).y;

      await clickQuote(page, { shown, quote: FIRST });
      await first.getByRole("button", { name: "Resolve" }).click();

      await expect(first).toHaveCount(0);
      await expect(resolvedToggle).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(first).toBeVisible();
      await expect
        .poll(async () => Math.abs((await boxOf(first)).y - before))
        .toBeLessThanOrEqual(1);

      await clickQuote(page, { shown, quote: FIRST });
      await first.getByRole("button", { name: "Resolve" }).click();
      await expect(first).toHaveCount(0);
      await resolvedToggle.click();
      await expect(resolvedToggle).toHaveAttribute("aria-expanded", "true");
      const resolved = commentColumn(page).getByRole("article", {
        name: `Resolved thread on "${FIRST}"`,
      });
      await expect(resolved).toContainText("Resolved");
      await resolved
        .getByRole("button", { name: `Reopen the thread on "${FIRST}"` })
        .click();

      await expect(first).toHaveAttribute("aria-current", "true");
      await expectBeside(shown, { card: first, quote: FIRST });
    },
    { env: fakeClaude() },
  );
});

test("a thread whose passage was rewritten moves, struck, to Outdated at the bottom of the column", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Outdate in the column");
      await openColumnInFullPage(page, created);
      await expect(commentThread(page, FIRST)).toBeVisible();

      writeTaskDocument(
        created.taskFolder,
        "plan.md",
        PLAN.replace(
          "We throttle every token by key.",
          "We cap callers by key.",
        ),
      );

      const outdated = commentColumn(page).getByRole("region", {
        name: "Outdated comments",
      });
      await expect(outdated).toBeVisible();
      await expect(outdated).toContainText("Outdated");
      const card = outdated.getByRole("article", {
        name: `Comment thread on "${FIRST}"`,
      });
      await expect(card).toContainText("The quoted text changed");
      const quoteThenCommentWithTheSameText = card.getByText(FIRST, {
        exact: true,
      });
      await expect(quoteThenCommentWithTheSameText).toHaveCount(2);
      await expect(quoteThenCommentWithTheSameText.first()).toHaveCSS(
        "text-decoration-line",
        "line-through",
      );
      await expect(quoteThenCommentWithTheSameText.last()).not.toHaveCSS(
        "text-decoration-line",
        "line-through",
      );
      await expect(
        commentColumn(page).locator(`[data-column-card]`).filter({ has: card }),
      ).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("without the column, the open card under a block is at most 448 px wide", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const created = await createTask(app, page, "Bound the inline card");
      const shown = await openCommentedPlan(page, created);
      expect(await documentWidth(shown)).toBeGreaterThan(INLINE_WIDTH + 64);

      await clickQuote(page, { shown, quote: FIRST });

      const first = commentThread(page, FIRST);
      await expect(first).toHaveAttribute("aria-current", "true");
      expect((await boxOf(first)).width).toBeLessThanOrEqual(INLINE_WIDTH);
    },
    { env: fakeClaude() },
  );
});
