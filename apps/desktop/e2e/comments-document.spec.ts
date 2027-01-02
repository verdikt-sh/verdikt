import { rmSync } from "node:fs";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import {
  askToDeleteComment,
  commentOnDocument,
  commentsButton,
  openCommentsMenu,
  rowsPlacedBelow,
  selectedText,
  sizeWindowKeepingDeviceScale,
} from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  approveBubble,
  commentComposer,
  commentThread,
  highlightedPassages,
  openAddFile,
  reader,
  scrollReader,
  selectionBubble,
  selectPassage,
  tab,
  taskDocumentRow,
  taskPanel,
  textEnd,
  writeTaskDocument,
} from "./reader-screen.js";
import { reopenApp } from "./server-screen.js";

const WINDOW = { width: 1440, height: 900 };
const PLAN = [
  "# The plan",
  "",
  "We throttle every token by key.",
  "",
  "The second paragraph keeps going.",
  "",
].join("\n");
const TWICE = [
  "# Keys",
  "",
  "Throttle by the key of the caller.",
  "",
  "Rotate the key every month.",
  "",
].join("\n");

const LONG = [
  "# The long plan",
  "",
  "We throttle every token by key.",
  "",
  ...Array.from({ length: 300 }, (_, index) => [
    `Paragraph ${index} goes on about limits.`,
    "",
  ]).flat(),
].join("\n");
const INLINE_WIDTH = 448;
const STYLED = [
  "Rename `sessionCount` to **activeSessions** here, the _old_ name hides",
  "closed ones; ~~drop it~~, see [the notes](https://example.com/notes)",
  "and **leave `count` _alone_** while **this stays open",
].join(" ");

type FieldMirror = {
  metrics: Record<string, string>[];
  lines: { field: number; mirror: number; lineHeight: number };
  widths: { field: number; mirror: number };
  drift: number;
};

function measureFieldMirror(composer: Locator): Promise<FieldMirror> {
  return composer.evaluate((root) => {
    const field = root.querySelector("textarea");
    const mirror = root.querySelector<HTMLElement>(
      "[data-slot=input-group-mirror]",
    );
    if (field === null || mirror === null) {
      throw new Error("expected the field and the text behind it");
    }
    const charRects = (element: HTMLElement, count: number): DOMRect[] => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (
        let node = walker.nextNode();
        node !== null && rects.length < count;
        node = walker.nextNode()
      ) {
        const length = node.textContent?.length ?? 0;
        for (let at = 0; at < length && rects.length < count; at += 1) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          rects.push(range.getBoundingClientRect());
        }
      }
      return rects;
    };
    const plain = mirror.cloneNode(false);
    if (!(plain instanceof HTMLElement)) throw new Error("no plain copy");
    plain.textContent = mirror.textContent;
    mirror.after(plain);
    const count = field.value.length;
    const styled = charRects(mirror, count);
    const typed = charRects(plain, count);
    plain.remove();
    const drift = Math.max(
      ...styled.map((rect, index) => {
        const other = typed[index];
        return other === undefined
          ? Number.POSITIVE_INFINITY
          : Math.max(
              Math.abs(rect.left - other.left),
              Math.abs(rect.top - other.top),
            );
      }),
    );
    const metrics = [field, mirror].map((element) => {
      const style = getComputedStyle(element);
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        padding: style.padding,
        borderWidth: style.borderWidth,
        whiteSpace: style.whiteSpace,
        overflowWrap: style.overflowWrap,
      };
    });
    mirror.style.bottom = "auto";
    const lines = {
      field: field.scrollHeight,
      mirror: mirror.offsetHeight,
      lineHeight: Number.parseFloat(getComputedStyle(field).lineHeight),
    };
    mirror.style.bottom = "";
    return {
      metrics,
      lines,
      widths: { field: field.clientWidth, mirror: mirror.clientWidth },
      drift: styled.length === count ? drift : Number.POSITIVE_INFINITY,
    };
  });
}

const LONG_CHANGE = `# Change

## \`src/steps.ts\`

Every step.

\`\`\`diff
${Array.from({ length: 1500 }, (_, index) => ` const step${index} = ${index};${index === 2 ? " wide".repeat(80) : ""}`).join("\n")}
\`\`\`
`;

function unpinnedInView(shown: Locator): Promise<(string | null)[]> {
  return shown.evaluate((element) => {
    const view = element.getBoundingClientRect();
    return [...element.querySelectorAll("[data-diff] [data-line]")]
      .filter((line) => {
        const { top, bottom } = line.getBoundingClientRect();
        return bottom > view.top && top < view.bottom;
      })
      .filter(
        (line) => getComputedStyle(line, "::before").position !== "sticky",
      )
      .map((line) => line.textContent);
  });
}

function foundLine(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const [found] = CSS.highlights.get("reader-find-current") ?? [];
    const line = found?.startContainer.parentElement?.closest("[data-line]");
    return line?.textContent ?? null;
  });
}

function pinnedNumbers(diff: Locator): Promise<number> {
  return diff.evaluate(
    (element) =>
      [...element.querySelectorAll("[data-line]")].filter(
        (line) => getComputedStyle(line, "::before").position === "sticky",
      ).length,
  );
}

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openDocument(page: Page, name: string): Promise<Locator> {
  await taskDocumentRow(page, name).getByRole("link").click();
  const shown = reader(page, name);
  await expect(shown.locator("[data-block] h1")).toBeVisible();
  return shown;
}

async function addDocument(page: Page, name: string): Promise<void> {
  const popover = await openAddFile(page);
  await popover
    .getByRole("list", { name: "Artifacts" })
    .getByRole("link", { name })
    .click();
  await expect(reader(page, name).locator("[data-block] h1")).toBeVisible();
}

async function bubbleGap(page: Page): Promise<number> {
  const bubble = await selectionBubble(page).boundingBox();
  if (bubble === null) return -1;
  const selectionTop = await page.evaluate(
    () => document.getSelection()?.getRangeAt(0).getClientRects()[0]?.top ?? 0,
  );
  return selectionTop - (bubble.y + bubble.height);
}

async function clickQuote(
  page: Page,
  { shown, quote }: { shown: Locator; quote: string },
): Promise<void> {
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
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

function paragraph(shown: Locator, text: string): Locator {
  return shown.locator("[data-block]").filter({ hasText: text });
}

async function comment(
  page: Page,
  {
    scope,
    from,
    to,
    body,
  }: { scope: Locator; from: string; to: string; body: string },
): Promise<void> {
  await selectPassage(page, { scope, from, to });
  await selectionBubble(page).click();
  const composer = commentComposer(page);
  await expect(
    composer.getByRole("textbox", { name: "Comment" }),
  ).toBeFocused();
  await page.keyboard.type(body);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(composer).toBeHidden();
}

test("selecting a passage, Comment and a reply create a highlighted thread, and a selection over two paragraphs keeps the first", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Comment the plan");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      const first = paragraph(shown, "We throttle");

      await selectPassage(page, {
        scope: first,
        from: "throttle",
        to: "token",
      });
      await expect(selectionBubble(page)).toBeVisible();
      await selectionBubble(page).click();
      const composer = commentComposer(page);
      await expect(composer).toContainText("throttle every token");
      await expect(
        composer.getByRole("textbox", { name: "Comment" }),
      ).toBeFocused();
      await page.keyboard.type("Which key?");
      await page.keyboard.press("ControlOrMeta+Enter");

      const thread = commentThread(page, "throttle every token");
      await expect(composer).toBeHidden();
      await expect(thread).toContainText("Which key?");
      await thread.getByRole("textbox", { name: "Reply" }).fill("The API key.");
      await thread
        .getByRole("textbox", { name: "Reply" })
        .press("ControlOrMeta+Enter");
      await expect(thread).toContainText("The API key.");
      const counter = first.getByRole("button", {
        name: "1 comment on this passage",
      });
      await expect(counter).toBeVisible();
      const box = await counter.boundingBox();
      const end = await textEnd(first);
      expect(box?.x).toBeGreaterThanOrEqual(end.right - 1);
      expect(box?.y).toBeLessThan(end.bottom);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(end.top);
      await expect
        .poll(async () =>
          (await highlightedPassages(page)).some(
            ({ text, block }) =>
              text === "throttle every token" && block.includes("We throttle"),
          ),
        )
        .toBe(true);

      await comment(page, {
        scope: shown,
        from: "by key",
        to: "second",
        body: "Per key or per user?",
      });

      await expect(commentThread(page, "by key.")).toContainText(
        "Per key or per user?",
      );
      await expect(
        first.getByRole("button", { name: "2 comments on this passage" }),
      ).toBeVisible();
      await expect(
        paragraph(shown, "The second paragraph").getByRole("button", {
          name: /on this passage/u,
        }),
      ).toHaveCount(0);
      await expect
        .poll(async () =>
          (await highlightedPassages(page))
            .filter(({ text }) => text !== "throttle every token")
            .map(({ text, block }) => ({
              text,
              first: block.includes("We throttle"),
            })),
        )
        .toEqual([{ text: "by key.", first: true }]);
    },
    { env: fakeClaude() },
  );
});

test("the comment field styles inline Markdown as it is typed, markers faded, and every character stays under the caret across wrapped lines, light and dark", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Style a comment");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await selectPassage(page, {
        scope: paragraph(shown, "We throttle"),
        from: "throttle",
        to: "token",
      });
      await selectionBubble(page).click();
      const composer = commentComposer(page);
      const field = composer.getByRole("textbox", { name: "Comment" });
      await expect(field).toBeFocused();

      await page.keyboard.type(STYLED);

      const mirror = composer.locator("[data-slot=input-group-mirror]");
      await expect(mirror.locator("span.italic").first()).toHaveText("_old_");
      await expect(mirror.locator("span.line-through")).toHaveText(
        "~~drop it~~",
      );
      await expect(mirror).toContainText("**this stays open");
      await expect(field).toHaveCSS("color", "rgba(0, 0, 0, 0)");
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator("html.dark")).toHaveCount(
          theme === "dark" ? 1 : 0,
        );
        const measured = await measureFieldMirror(composer);
        expect(measured.metrics[1]).toEqual(measured.metrics[0]);
        expect(measured.widths.mirror).toBe(measured.widths.field);
        expect(measured.lines.field).toBeGreaterThan(
          3 * measured.lines.lineHeight,
        );
        expect(measured.lines.mirror).toBe(measured.lines.field);
        expect(measured.drift).toBeLessThan(0.5);
        await field.evaluate((element) => {
          if (element instanceof HTMLTextAreaElement) {
            const start = element.value.indexOf("activeSessions");
            element.setSelectionRange(start, start + "activeSessions".length);
          }
        });
        await test.info().attach(`comment-field-${theme}`, {
          body: await composer.screenshot({ caret: "initial" }),
          contentType: "image/png",
        });
      }
      await page.emulateMedia({ colorScheme: "light" });
    },
    { env: fakeClaude() },
  );
});

test("a draft keeps its text when its passage scrolls away and back, and across a switch to another tab", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Draft a comment");
      writeTaskDocument(taskFolder, "long.md", LONG);
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "long.md");
      await selectPassage(page, {
        scope: paragraph(shown, "We throttle"),
        from: "throttle",
        to: "token",
      });
      await selectionBubble(page).click();
      const field = commentComposer(page).getByRole("textbox", {
        name: "Comment",
      });
      await expect(field).toBeFocused();
      await page.keyboard.type("Which key?");

      await scrollReader(shown, "bottom");
      await expect(commentComposer(page)).toBeHidden();
      await scrollReader(shown, "top");

      await expect(field).toHaveValue("Which key?");

      await addDocument(page, "plan.md");
      await expect(commentComposer(page)).toBeHidden();
      await tab(page, "long.md").click();

      await expect(field).toHaveValue("Which key?");
      await expect(commentComposer(page)).toContainText("throttle every token");
    },
    { env: fakeClaude() },
  );
});

test("a short quote present twice anchors to the one selected, by its context", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Comment the keys");
      writeTaskDocument(taskFolder, "keys.md", TWICE);
      const shown = await openDocument(page, "keys.md");

      await comment(page, {
        scope: paragraph(shown, "Rotate"),
        from: "the key",
        to: "the key",
        body: "Which one?",
      });
      await expect(commentThread(page, "the key")).toContainText("Which one?");

      await page.reload();
      const again = reader(page, "keys.md");
      await expect(again.locator("[data-block] h1")).toBeVisible();
      await expect(
        paragraph(again, "Rotate").getByRole("button", {
          name: "1 comment on this passage",
        }),
      ).toBeVisible();
      await expect(
        paragraph(again, "Throttle").getByRole("button", {
          name: /on this passage/u,
        }),
      ).toHaveCount(0);
      const passages = await highlightedPassages(page);
      expect(passages).toHaveLength(1);
      expect(passages[0]?.text).toBe("the key");
      expect(passages[0]?.block).toContain("Rotate");
    },
    { env: fakeClaude() },
  );
});

test("with no server, a thread made from a selection survives a relaunch and comes back open", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    const taskId = await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await page.setViewportSize(WINDOW);
        const created = await createTask(app, page, "Keep the comment");
        writeTaskDocument(created.taskFolder, "plan.md", PLAN);
        const shown = await openDocument(page, "plan.md");
        await comment(page, {
          scope: paragraph(shown, "We throttle"),
          from: "throttle",
          to: "token",
          body: "Which key?",
        });
        await expect(commentThread(page, "throttle every token")).toBeVisible();
        await expect
          .poll(() =>
            page.evaluate(
              () => localStorage.getItem("verdikt:task-panels") ?? "",
            ),
          )
          .toMatch(/"thread":"[^"]+"/u);
        return created.taskId;
      },
      { env: fakeClaude(), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await page.setViewportSize(WINDOW);
        await expect(
          page.getByRole("link", { name: "New task" }),
        ).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}`, "u"));
        const shown = reader(page, "plan.md");

        const counter = paragraph(shown, "We throttle").getByRole("button", {
          name: "1 comment on this passage",
        });
        await expect(counter).toBeVisible();
        const thread = commentThread(page, "throttle every token");
        await expect(thread).toContainText("Which key?");
        await expect
          .poll(async () =>
            (await highlightedPassages(page)).map(({ text }) => text),
          )
          .toEqual(["throttle every token"]);
      },
      { env: fakeClaude(), home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});

test("Resolve hides the thread, its highlight and its counter, and Undo brings them back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Resolve a comment");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      const first = paragraph(shown, "We throttle");
      await comment(page, {
        scope: first,
        from: "throttle",
        to: "token",
        body: "Which key?",
      });
      const thread = commentThread(page, "throttle every token");
      const counter = first.getByRole("button", {
        name: "1 comment on this passage",
      });
      await expect(counter).toBeVisible();

      await thread.getByRole("button", { name: "Resolve" }).click();

      await expect(thread).toBeHidden();
      await expect(counter).toBeHidden();
      await expect.poll(() => highlightedPassages(page)).toEqual([]);
      const resolved = page.getByText("Thread resolved");
      await expect(resolved).toBeVisible();

      await page.getByRole("button", { name: "Undo" }).click();

      await expect(counter).toBeVisible();
      await expect
        .poll(async () =>
          (await highlightedPassages(page)).map(({ text }) => text),
        )
        .toEqual(["throttle every token"]);
    },
    { env: fakeClaude() },
  );
});

test("Approve leaves an open Looks good, counted and highlighted on the passage, with no card", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Approve a passage");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      const first = paragraph(shown, "We throttle");
      await selectPassage(page, {
        scope: first,
        from: "throttle",
        to: "token",
      });

      await approveBubble(page).click();

      await expect(approveBubble(page)).toBeHidden();
      await expect(commentComposer(page)).toBeHidden();
      await expect(commentThread(page, "throttle every token")).toBeHidden();
      await expect(
        first.getByRole("button", { name: "1 comment on this passage" }),
      ).toBeVisible();
      await expect
        .poll(async () =>
          (await highlightedPassages(page)).map(({ text }) => text),
        )
        .toEqual(["throttle every token"]);
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 1 open",
      );

      const menu = await openCommentsMenu(page);
      const open = menu.getByRole("list", { name: "Open comments" });
      await expect(open.getByRole("listitem")).toHaveCount(1);
      await expect(open).toContainText("throttle every token");
      await expect(open).toContainText("Looks good");
      await expect(
        menu.getByRole("list", { name: "Resolved comments" }),
      ).toBeHidden();
    },
    { env: fakeClaude() },
  );
});

test("Resolve opens the next thread of the passage, and the other threads stay shown", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(
        app,
        page,
        "Resolve one of three",
      );
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      const first = paragraph(shown, "We throttle");
      for (const [from, to, body] of [
        ["throttle", "throttle", "Why throttle?"],
        ["every", "token", "Every one?"],
        ["by", "key", "Which key?"],
      ] as const) {
        await comment(page, { scope: first, from, to, body });
      }
      await expect(
        first.getByRole("button", { name: "3 comments on this passage" }),
      ).toBeVisible();
      const middle = commentThread(page, "every token");
      await middle.getByRole("button", { name: /^Open the thread/u }).click();
      await expect(
        middle.getByRole("button", { name: "Resolve" }),
      ).toBeVisible();

      await middle.getByRole("button", { name: "Resolve" }).click();

      await expect(middle).toBeHidden();
      await expect(commentThread(page, "throttle")).toBeVisible();
      const next = commentThread(page, "by key");
      await expect(next).toHaveAttribute("aria-current", "true");
      await expect(next.getByRole("textbox", { name: "Reply" })).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("Delete asks for a confirmation, and Cancel or Escape keeps the comment with no notice", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Keep a comment");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await comment(page, {
        scope: paragraph(shown, "We throttle"),
        from: "throttle",
        to: "token",
        body: "Which key?",
      });
      const thread = commentThread(page, "throttle every token");
      const actions = thread.getByRole("button", { name: "Comment actions" });

      const dialog = await askToDeleteComment(page, { thread, index: 0 });
      await expect(dialog).toContainText(
        "It is the last comment of its thread, so the thread goes too.",
      );
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await dialog.getByRole("button", { name: "Cancel" }).click();

      await expect(dialog).toBeHidden();
      await expect(actions).toBeFocused();
      await expect(thread).toContainText("Which key?");

      await askToDeleteComment(page, { thread, index: 0 });
      await page.keyboard.press("Escape");

      await expect(dialog).toBeHidden();
      await expect(thread).toContainText("Which key?");
      await expect(page.getByText("Comment deleted")).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

test("Delete in the confirmation, or ⌘↵, deletes the comment, and the last one takes its thread along", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Delete comments");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      const first = paragraph(shown, "We throttle");
      await comment(page, {
        scope: first,
        from: "throttle",
        to: "token",
        body: "Which key?",
      });
      const thread = commentThread(page, "throttle every token");
      const reply = thread.getByRole("textbox", { name: "Reply" });
      await reply.fill("The API key.");
      await reply.press("ControlOrMeta+Enter");
      await expect(thread).toContainText("The API key.");

      const dialog = await askToDeleteComment(page, { thread, index: 1 });
      await expect(dialog).toContainText("The rest of the thread stays.");
      await dialog.getByRole("button", { name: /^Delete/u }).click();

      await expect(dialog).toBeHidden();
      await expect(thread).not.toContainText("The API key.");
      await expect(thread).toContainText("Which key?");
      await expect(reply).toBeFocused();
      await expect(page.getByText("Comment deleted")).toBeVisible();

      await askToDeleteComment(page, { thread, index: 0 });
      await page.keyboard.press("ControlOrMeta+Enter");

      await expect(dialog).toBeHidden();
      await expect(thread).toBeHidden();
      await expect(
        first.getByRole("button", { name: /on this passage/u }),
      ).toHaveCount(0);
      await expect.poll(() => highlightedPassages(page)).toEqual([]);
      await expect(shown).toBeFocused();
    },
    { env: fakeClaude() },
  );
});

test("a thread whose passage was rewritten moves, struck, to Outdated at the end of the document", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Rewrite the plan");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await comment(page, {
        scope: paragraph(shown, "We throttle"),
        from: "throttle",
        to: "token",
        body: "Which key?",
      });
      await expect(commentThread(page, "throttle every token")).toBeVisible();

      writeTaskDocument(
        taskFolder,
        "plan.md",
        PLAN.replace("We throttle every token by key.", "We cap each caller."),
      );

      const outdated = page.getByRole("region", { name: "Outdated comments" });
      await expect(outdated).toBeVisible();
      await expect(outdated).toContainText("Outdated");
      await expect(outdated).toContainText("1");
      const card = outdated.getByRole("article", {
        name: 'Comment thread on "throttle every token"',
      });
      await expect(card).toContainText("The quoted text changed");
      await expect(card.getByText("throttle every token")).toHaveCSS(
        "text-decoration-line",
        "line-through",
      );
      const last = shown.locator("[data-block]").last();
      const lastBox = await last.boundingBox();
      const sectionBox = await outdated.boundingBox();
      expect(sectionBox?.y ?? 0).toBeGreaterThan(lastBox?.y ?? 0);
      await expect(
        shown.getByRole("button", { name: /on this passage/u }),
      ).toHaveCount(0);
      await expect.poll(() => highlightedPassages(page)).toEqual([]);
    },
    { env: fakeClaude() },
  );
});

test("dragging over words below an open thread, right after a reply or from its focused Reply field, quotes exactly those words", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const { taskFolder } = await createTask(app, page, "Reply then drag");
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      const shown = await openDocument(page, "plan.md");
      await comment(page, {
        scope: paragraph(shown, "We throttle"),
        from: "throttle",
        to: "token",
        body: "Which key?",
      });
      const thread = commentThread(page, "throttle every token");
      const reply = thread.getByRole("textbox", { name: "Reply" });
      const second = paragraph(shown, "The second paragraph");

      await reply.click();
      await expect(reply).toBeFocused();
      await rowsPlacedBelow(thread);
      await selectPassage(page, {
        scope: second,
        from: "paragraph",
        to: "going",
      });

      await expect.poll(() => selectedText(page)).toBe("paragraph keeps going");

      await reply.click();
      await page.keyboard.type("The API key.");
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(reply).toHaveValue("");
      await expect(
        thread.locator("p", { hasText: "The API key." }),
      ).toHaveCount(1);
      await expect(reply).toBeFocused();
      await rowsPlacedBelow(thread);

      await selectPassage(page, { scope: second, from: "second", to: "keeps" });

      await expect
        .poll(() => selectedText(page))
        .toBe("second paragraph keeps");
      await expect(selectionBubble(page)).toBeVisible();
      await expect.poll(() => bubbleGap(page)).toBeGreaterThanOrEqual(0);
      expect(await bubbleGap(page)).toBeLessThan(16);
      await selectionBubble(page).click();
      await expect(commentComposer(page).locator("p")).toHaveText(
        "second paragraph keeps",
      );
    },
    { env: fakeClaude() },
  );
});

test("the open card under a block is at most 448 px wide", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await sizeWindowKeepingDeviceScale(app, WINDOW);
      const { taskId, taskFolder } = await createTask(
        app,
        page,
        "Bound the inline card",
      );
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await commentOnDocument(page, {
        taskId,
        name: "plan.md",
        quotes: ["throttle every token", "by key"],
      });
      const shown = await openDocument(page, "plan.md");
      await expect(
        shown.getByRole("button", { name: "2 comments on this passage" }),
      ).toBeVisible();
      const documentBox = await shown.boundingBox();
      expect(documentBox?.width).toBeGreaterThan(INLINE_WIDTH + 64);

      await clickQuote(page, { shown, quote: "throttle every token" });

      const first = commentThread(page, "throttle every token");
      await expect(first).toHaveAttribute("aria-current", "true");
      const box = await first.boundingBox();
      expect(box?.width).toBeLessThanOrEqual(INLINE_WIDTH);
    },
    { env: fakeClaude() },
  );
});

test("the line numbers of a long diff stay put when it scrolls sideways, wherever the reader is, and few of them are pinned at once", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Review the change");
      writeTaskDocument(taskFolder, "change.md", LONG_CHANGE);
      const shown = await openDocument(page, "change.md");
      const diff = shown.locator("[data-diff]");
      await expect(diff).toBeVisible();
      await diff.evaluate((element) => {
        element.scrollLeft = 200;
      });

      for (const place of [0, 0.5, 1, 0]) {
        await shown.evaluate((element, at) => {
          element.scrollTop = element.scrollHeight * at;
        }, place);
        await expect.poll(() => unpinnedInView(shown)).toEqual([]);
      }
      expect(await pinnedNumbers(diff)).toBeLessThan(600);

      await diff.evaluate((element) => {
        element.scrollLeft = 0;
      });
      await selectPassage(page, {
        scope: diff,
        from: "step3 ",
        to: "step5",
      });
      expect(await selectedText(page)).toBe(
        "step3 = 3;\nconst step4 = 4;\nconst step5",
      );

      await diff.evaluate((element) => {
        element.scrollLeft = 200;
      });
      const find = taskPanel(page).getByRole("search");
      await expect(async () => {
        await sendKeys(app, shortcut("find"));
        await expect(find.getByRole("textbox")).toBeFocused({ timeout: 1000 });
      }).toPass();
      await find.getByRole("textbox").fill("= 1499;");
      await expect(find).toContainText("1 of 1");
      await expect.poll(() => foundLine(page)).toBe(" const step1499 = 1499;");
      await expect.poll(() => unpinnedInView(shown)).toEqual([]);
    },
    { env: fakeClaude() },
  );
});
