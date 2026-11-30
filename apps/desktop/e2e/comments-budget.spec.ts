import { expect, type Locator, type Page, test } from "@playwright/test";

import { documentOf, quoteOf } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  createCommentThreads,
  installHostClientProbe,
  probedDocumentPath,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  highlightedPassages,
  reader,
  scrollReader,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };
const THREADS = 200;
const REWRITTEN = 100;
const KEPT = (REWRITTEN + THREADS) / 2;

async function pathOf(page: Page, taskId: string): Promise<string> {
  let path = "";
  await expect
    .poll(async () => {
      path = await probedDocumentPath(page, taskId, "review.md").catch(
        () => "",
      );
      return path;
    })
    .not.toBe("");
  return path;
}

async function reachParagraph(
  shown: Locator,
  paragraph: number,
): Promise<boolean> {
  return shown.evaluate((element, target) => {
    const numbered = [...element.querySelectorAll("[data-block]")].flatMap(
      (block) => {
        const found = /^(?:Paragraph|Section) (\d+) /.exec(block.textContent);
        return found === null ? [] : [{ block, index: Number(found[1]) }];
      },
    );
    const first = numbered[0];
    const last = numbered.at(-1);
    if (first === undefined || last === undefined) {
      element.scrollTop = 0;
      return false;
    }
    const view = element.getBoundingClientRect();
    const reached = numbered.find(({ index }) => index === target);
    if (reached !== undefined) {
      const box = reached.block.getBoundingClientRect();
      if (box.top >= view.top && box.bottom <= view.bottom) return true;
      element.scrollTop += box.top - view.top - view.height / 2;
      return false;
    }
    const step =
      (last.block.getBoundingClientRect().bottom -
        first.block.getBoundingClientRect().top) /
      (last.index - first.index + 1);
    const from = target < first.index ? first : last;
    element.scrollTop +=
      from.block.getBoundingClientRect().top -
      view.top +
      (target - from.index) * step -
      view.height / 2;
    return false;
  }, paragraph);
}

async function keptOnScreen(
  page: Page,
  shown: Locator,
): Promise<{ shown: number; counted: number; painted: number }> {
  if (!(await reachParagraph(shown, KEPT))) {
    return { shown: 0, counted: 0, painted: 0 };
  }
  const blocks = await shown.evaluate(
    (element, { rewritten, threads }) =>
      [...element.querySelectorAll("[data-block]")].flatMap((block) => {
        const found = /^Paragraph (\d+) reads/.exec(block.textContent);
        const index = Number(found?.[1] ?? -1);
        if (index < rewritten || index >= threads) return [];
        return [
          {
            quote: `Paragraph ${String(index)} reads`,
            counted:
              block.querySelector("[data-comment-count] button") !== null,
          },
        ];
      }),
    { rewritten: REWRITTEN, threads: THREADS },
  );
  const painted = new Set(
    (await highlightedPassages(page)).map(({ text }) => text),
  );
  return {
    shown: blocks.length,
    counted: blocks.filter(({ counted }) => counted).length,
    painted: blocks.filter(({ quote }) => painted.has(quote)).length,
  };
}

test.afterEach(() => {
  cleanCreatedTasks();
});

test("200 threads re-anchor after a rewrite of half the document, its long tasks recorded", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskId, taskFolder } = await createTask(
        app,
        page,
        "Review the long plan",
      );
      writeTaskDocument(taskFolder, "review.md", documentOf(0));
      await installHostClientProbe(page, test.info().outputPath("probe"));
      const path = await pathOf(page, taskId);
      const created = await createCommentThreads(page, {
        taskId,
        path,
        quotes: Array.from({ length: THREADS }, (_, index) => quoteOf(index)),
      });
      expect(created).toBe(THREADS);

      await taskDocumentRow(page, "review.md").getByRole("link").click();
      const shown = reader(page, "review.md");
      await expect(
        shown
          .locator("[data-block]")
          .filter({ hasText: quoteOf(0) })
          .getByRole("button", { name: "1 comment on this passage" }),
      ).toBeVisible();
      await scrollReader(shown, "bottom");

      const readerByCss = page.locator(
        '[role="document"][aria-label="review.md"]',
      );
      const outdated = page.locator('section[aria-label="Outdated comments"]');
      await watchLongTasks(page);
      writeTaskDocument(taskFolder, "review.md", documentOf(REWRITTEN));
      await expect
        .poll(async () => {
          await scrollReader(readerByCss, "bottom");
          return outdated.count();
        })
        .toBe(1);
      await expect(
        outdated.getByText(String(REWRITTEN), { exact: true }),
      ).toBeVisible();

      recordLongTasks(
        "Comments: re-anchor 200 threads after a rewrite",
        await longTasksSeen(page),
      );

      await expect
        .poll(async () => {
          const kept = await keptOnScreen(page, shown);
          return (
            kept.shown > 0 &&
            kept.counted === kept.shown &&
            kept.painted === kept.shown
          );
        })
        .toBe(true);
    },
    { env: fakeClaude() },
  );
});
