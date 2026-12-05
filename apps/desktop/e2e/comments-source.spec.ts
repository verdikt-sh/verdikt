import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  commentOnDocument,
  openCommentsMenu,
  rowsPlacedBelow,
  selectedText,
  sizeWindowKeepingDeviceScale,
} from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  commentComposer,
  commentThread,
  counterTint,
  highlightedLines,
  lineCounter,
  reader,
  scrollReader,
  selectionBubble,
  selectPassage,
  showView,
  sourceLine,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import { taskRow } from "./session-status-screen.js";

const WINDOW = { width: 1440, height: 900 };
const PLAN = [
  "# The plan",
  "",
  "We throttle every token by key.",
  "",
  "The second paragraph keeps going.",
  "",
].join("\n");
const QUOTE = "throttle every token";
const FAR = "far passage";
const LONG = [
  "# The plan",
  "",
  ...Array.from({ length: 160 }, (_, index) => [
    `Filler paragraph ${String(index + 1)} says nothing.`,
    "",
  ]).flat(),
  "The far passage needs a key.",
  "",
].join("\n");
const FAR_LINE = 323;
const TRANSPARENT = "rgba(0, 0, 0, 0)";

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openDocument(page: Page, name: string): Promise<Locator> {
  await taskDocumentRow(page, name).getByRole("link").click();
  const shown = reader(page, name);
  await expect(shown.locator("[data-block] h1")).toBeVisible();
  return shown;
}

async function commentThePlan(page: Page, shown: Locator): Promise<void> {
  await selectPassage(page, {
    scope: shown.locator("[data-block]").filter({ hasText: "We throttle" }),
    from: "throttle",
    to: "token",
  });
  await selectionBubble(page).click();
  const composer = commentComposer(page);
  await expect(
    composer.getByRole("textbox", { name: "Comment" }),
  ).toBeFocused();
  await page.keyboard.type("Which key?");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(composer).toBeHidden();
  await expect(commentThread(page, QUOTE)).toBeVisible();
}

test("a commented line shows a tinted counter, and its thread opens under the line, pushing the next line down", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Comment the source");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await shown
        .getByRole("button", { name: "1 comment on this passage" })
        .click();
      await expect(commentThread(page, QUOTE)).toBeHidden();

      await showView(page, "Source");

      const counter = lineCounter(page, 3);
      await expect(counter).toHaveAccessibleName("1 comment on line 3");
      await expect(counter).toHaveText("1");
      await expect(counter).toHaveAttribute("aria-expanded", "false");
      const closed = await counterTint(page, 3);
      expect(closed).not.toBe(TRANSPARENT);
      await expect(lineCounter(page, 5)).toHaveCount(0);

      await counter.click();

      const card = commentThread(page, QUOTE);
      await expect(card).toBeVisible();
      await expect(card).toContainText("Which key?");
      await expect(counter).toHaveAttribute("aria-expanded", "true");
      await expect.poll(() => counterTint(page, 3)).not.toBe(closed);
      const lineBox = await sourceLine(page, 3).boundingBox();
      const cardBox = await card.boundingBox();
      const nextBox = await sourceLine(page, 4).boundingBox();
      const cardBottom = (cardBox?.y ?? 0) + (cardBox?.height ?? 0);
      expect(cardBox?.y ?? 0).toBeGreaterThanOrEqual(
        (lineBox?.y ?? 0) + (lineBox?.height ?? 0) - 1,
      );
      expect(nextBox?.y ?? 0).toBeGreaterThanOrEqual(cardBottom - 1);

      await counter.click();

      await expect(card).toBeHidden();
      await expect(counter).toHaveAttribute("aria-expanded", "false");
    },
    { env: fakeClaude() },
  );
});

test("a reply and Resolve from the Source hold when back in the rendered view", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Reply in the source");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await showView(page, "Source");
      const thread = commentThread(page, QUOTE);
      await expect(thread).toBeVisible();

      const reply = thread.getByRole("textbox", { name: "Reply" });
      await reply.fill("The API key.");
      await reply.press("ControlOrMeta+Enter");
      await expect(thread).toContainText("The API key.");
      await thread.getByRole("button", { name: "Resolve" }).click();

      await expect(thread).toBeHidden();
      await expect(lineCounter(page, 3)).toHaveCount(0);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(lineCounter(page, 3)).toBeVisible();

      await showView(page, "Rendered");

      await expect(
        shown.getByRole("button", { name: "1 comment on this passage" }),
      ).toBeVisible();
      await shown
        .getByRole("button", { name: "1 comment on this passage" })
        .click();
      await expect(commentThread(page, QUOTE)).toContainText("The API key.");
    },
    { env: fakeClaude() },
  );
});

test("a thread whose passage was rewritten moves, struck, to Outdated at the end of the Source", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Rewrite the source");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await showView(page, "Source");
      await expect(lineCounter(page, 3)).toBeVisible();

      writeTaskDocument(
        taskFolder,
        "plan.md",
        PLAN.replace("We throttle every token by key.", "We cap each caller."),
      );

      const source = page.getByRole("document", { name: "plan.md, source" });
      const outdated = source.getByRole("region", {
        name: "Outdated comments",
      });
      await expect(outdated).toBeVisible();
      const card = outdated.getByRole("article", {
        name: `Comment thread on "${QUOTE}"`,
      });
      await expect(card).toContainText("The quoted text changed");
      await expect(card.getByText(QUOTE)).toHaveCSS(
        "text-decoration-line",
        "line-through",
      );
      await expect(
        source.getByRole("button", { name: /on line/u }),
      ).toHaveCount(0);
      const lastBox = await sourceLine(page, 5).boundingBox();
      const sectionBox = await outdated.boundingBox();
      expect(sectionBox?.y ?? 0).toBeGreaterThan(lastBox?.y ?? 0);
    },
    { env: fakeClaude() },
  );
});

test("the thread left open comes back open after another task and a reload", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Keep the thread", {
        repo,
      });
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await page.waitForTimeout(600);

      await taskRow(page, "First task").click();
      await expect(commentThread(page, QUOTE)).toBeHidden();
      await taskRow(page, "Keep the thread").click();
      await expect(commentThread(page, QUOTE)).toBeVisible();

      await page.reload();
      await expect(reader(page, "plan.md")).toBeVisible();
      await expect(commentThread(page, QUOTE)).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("the quote is painted in its source line, a click on it opens its thread, and Escape closes it", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const { taskFolder } = await createTask(app, page, "Paint the source");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await shown
        .getByRole("button", { name: "1 comment on this passage" })
        .click();
      await expect(commentThread(page, QUOTE)).toBeHidden();

      await showView(page, "Source");

      await expect
        .poll(() => highlightedLines(page))
        .toEqual([{ text: QUOTE, line: 3, active: false }]);

      const line = sourceLine(page, 3).locator("[data-line]");
      const box = await line.evaluate((element, quote) => {
        let left = (element.textContent ?? "").indexOf(quote);
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (
          let node = walker.nextNode();
          node !== null && left !== -1;
          node = walker.nextNode()
        ) {
          if (!(node instanceof Text)) continue;
          if (left < node.length) {
            const range = document.createRange();
            range.setStart(node, left);
            range.setEnd(node, left + 1);
            const { right, top, height } = range.getBoundingClientRect();
            return { x: right - 1, y: top + height / 2 };
          }
          left -= node.length;
        }
        return null;
      }, QUOTE);
      if (box === null) throw new Error("no quote in line 3");
      await page.mouse.click(box.x, box.y);

      const card = commentThread(page, QUOTE);
      await expect(card).toBeVisible();
      await expect(lineCounter(page, 3)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect
        .poll(() => highlightedLines(page))
        .toEqual([{ text: QUOTE, line: 3, active: true }]);

      await page.keyboard.press("Escape");

      await expect(card).toBeHidden();
      await expect
        .poll(() => highlightedLines(page))
        .toEqual([{ text: QUOTE, line: 3, active: false }]);
    },
    { env: fakeClaude() },
  );
});

test("a thread selected far down the rendered view brings its line on screen in the Source, open", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Reach the far line");
      writeTaskDocument(taskFolder, "long.md", LONG);
      const shown = await openDocument(page, "long.md");
      await scrollReader(shown, "bottom");
      await selectPassage(page, {
        scope: shown.locator("[data-block]").filter({ hasText: "The far" }),
        from: "far",
        to: "passage",
      });
      await selectionBubble(page).click();
      await page.keyboard.type("Which key?");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(commentThread(page, FAR)).toBeVisible();
      await scrollReader(shown, "top");

      await showView(page, "Source");

      await expect(sourceLine(page, FAR_LINE)).toBeInViewport();
      await expect(commentThread(page, FAR)).toBeVisible();
      await expect(lineCounter(page, FAR_LINE)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect
        .poll(() => highlightedLines(page))
        .toEqual([{ text: FAR, line: FAR_LINE, active: true }]);
    },
    { env: fakeClaude() },
  );
});

test("an outdated thread chosen from the Comments menu in the Source brings the Outdated end on screen", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskId, taskFolder } = await createTask(
        app,
        page,
        "Reach the outdated end",
      );
      writeTaskDocument(taskFolder, "long.md", LONG);
      await commentOnDocument(page, { taskId, name: "long.md", quotes: [FAR] });
      await openDocument(page, "long.md");
      await showView(page, "Source");
      writeTaskDocument(
        taskFolder,
        "long.md",
        LONG.replace(
          "The far passage needs a key.",
          "The far end needs a key.",
        ),
      );
      await expect(lineCounter(page, FAR_LINE)).toHaveCount(0);
      await expect(sourceLine(page, 1)).toBeInViewport();

      const menu = await openCommentsMenu(page);
      await menu
        .getByRole("list", { name: "Outdated comments" })
        .getByRole("button", { name: new RegExp(FAR, "u") })
        .click();

      await expect(menu).toBeHidden();
      const source = page.getByRole("document", { name: "long.md, source" });
      const outdated = source.getByRole("region", {
        name: "Outdated comments",
      });
      await expect(outdated).toBeInViewport();
      await expect(
        outdated.getByRole("article", { name: `Comment thread on "${FAR}"` }),
      ).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("selecting text in the Source offers no Comment bubble", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Select the source");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await showView(page, "Source");
      await expect(lineCounter(page, 3)).toBeVisible();

      await selectPassage(page, {
        scope: sourceLine(page, 5).locator("[data-line]"),
        from: "second",
        to: "keeps",
      });
      await expect
        .poll(() => selectedText(page))
        .toBe("second paragraph keeps");
      await page.waitForTimeout(300);

      await expect(selectionBubble(page)).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("dragging over words below a thread open in the Source, right after a reply, selects exactly those words", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const { taskFolder } = await createTask(app, page, "Reply then drag");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await commentThePlan(page, shown);
      await showView(page, "Source");
      const thread = commentThread(page, QUOTE);
      const reply = thread.getByRole("textbox", { name: "Reply" });

      await reply.click();
      await page.keyboard.type("The API key.");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(reply).toHaveValue("");
      await expect(
        thread.locator("p", { hasText: "The API key." }),
      ).toHaveCount(1);
      await expect(reply).toBeFocused();
      await rowsPlacedBelow(thread);

      await selectPassage(page, {
        scope: sourceLine(page, 5).locator("[data-line]"),
        from: "second",
        to: "keeps",
      });

      await expect
        .poll(() => selectedText(page))
        .toBe("second paragraph keeps");
    },
    { env: fakeClaude() },
  );
});
