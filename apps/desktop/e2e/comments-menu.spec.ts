import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import {
  commentOnDocument,
  commentsButton,
  openCommentsMenu,
  openDocument,
  probedPathOfDocument,
} from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  createCommentThread,
  resolveCommentThread,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  commentThread,
  scrollReader,
  writeTaskDocument,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };
const FIRST = "throttle every token";
const NEAR = "Paragraph 2 goes on";
const FAR = "Paragraph 280 goes on";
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

test.afterEach(() => {
  cleanCreatedTasks();
});

async function documentWithThreads(
  app: ElectronApplication,
  { page, quotes }: { page: Page; quotes: string[] },
): Promise<string> {
  const { taskId, taskFolder } = await createTask(app, page, "Read the plan");
  writeTaskDocument(taskFolder, "plan.md", LONG);
  await commentOnDocument(page, { taskId, name: "plan.md", quotes });
  return taskFolder;
}

function borderAndHighlight(element: HTMLElement): {
  width: string;
  border: string;
  highlight: string;
} {
  const probe = document.createElement("span");
  probe.style.color = "var(--comment-highlight-active)";
  element.append(probe);
  const highlight = getComputedStyle(probe).color;
  probe.remove();
  const style = getComputedStyle(element);
  return {
    width: style.borderLeftWidth,
    border: style.borderLeftColor,
    highlight,
  };
}

test("a thread resolved in its card waits under Resolved in the menu, and Reopen puts it back on its passage, chosen, with the menu closed", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      await documentWithThreads(app, { page, quotes: [FIRST, NEAR] });
      const shown = await openDocument(page, "plan.md");
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 2 open",
      );

      const first = shown.locator("[data-block]").filter({ hasText: FIRST });
      const counter = first.getByRole("button", {
        name: "1 comment on this passage",
      });
      await counter.click();
      const thread = commentThread(page, FIRST);
      await thread.getByRole("button", { name: "Resolve" }).click();
      await expect(thread).toBeHidden();
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 1 open",
      );

      const menu = await openCommentsMenu(page);
      const open = menu.getByRole("list", { name: "Open comments" });
      await expect(open.getByRole("listitem")).toHaveCount(1);
      await expect(open).toContainText(NEAR);
      await expect(open).not.toContainText(FIRST);
      const resolved = menu.getByRole("list", { name: "Resolved comments" });
      await expect(resolved.getByRole("listitem")).toHaveCount(1);
      await expect(resolved).toContainText(FIRST);
      await expect(menu.getByText("Resolved", { exact: true })).toBeVisible();

      const quote = open.getByText(NEAR).first();
      const painted = await quote.evaluate(borderAndHighlight);
      expect(painted.width).toBe("2px");
      expect(painted.border).toBe(painted.highlight);

      await resolved
        .getByRole("button", { name: `Reopen the thread on "${FIRST}"` })
        .click();

      await expect(menu).toBeHidden();
      await expect(commentThread(page, FIRST)).toBeVisible();
      await expect(counter).toBeVisible();
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 2 open",
      );
      const reopened = await openCommentsMenu(page);
      await expect(
        reopened.getByRole("list", { name: "Resolved comments" }),
      ).toHaveCount(0);
      await expect(
        reopened
          .getByRole("list", { name: "Open comments" })
          .getByRole("button", { name: new RegExp(FIRST, "u") }),
      ).toHaveAttribute("aria-current", "true");
    },
    { env: fakeClaude() },
  );
});

test("choosing a thread far down brings its card on screen, and an outdated thread sits under Outdated and brings the end of the document", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const taskFolder = await documentWithThreads(app, {
        page,
        quotes: [FIRST, FAR],
      });
      const shown = await openDocument(page, "plan.md");
      await expect(
        shown.locator("[data-block]").filter({ hasText: FAR }),
      ).toHaveCount(0);

      const menu = await openCommentsMenu(page);
      await menu
        .getByRole("list", { name: "Open comments" })
        .getByRole("button", { name: new RegExp(FAR, "u") })
        .click();

      await expect(menu).toBeHidden();
      await expect(commentThread(page, FAR)).toBeInViewport();

      writeTaskDocument(
        taskFolder,
        "plan.md",
        LONG.replace("We throttle every token by key.", "We cap each caller."),
      );
      const section = page.getByRole("region", { name: "Outdated comments" });
      await expect
        .poll(async () => {
          await scrollReader(shown, "bottom");
          return section.count();
        })
        .toBe(1);
      await scrollReader(shown, "top");
      await expect(section).not.toBeInViewport();
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 2 open",
      );

      const again = await openCommentsMenu(page);
      const outdated = again.getByRole("list", { name: "Outdated comments" });
      await expect(
        again.getByText("· the quoted text changed", { exact: true }),
      ).toBeVisible();
      await expect(outdated.getByRole("listitem")).toHaveCount(1);
      await expect(outdated).toContainText(FIRST);
      await outdated
        .getByRole("button", { name: new RegExp(FIRST, "u") })
        .click();

      await expect(again).toBeHidden();
      await expect(section).toBeInViewport();
    },
    { env: fakeClaude() },
  );
});

function linesShown(element: HTMLElement): {
  overflow: number;
  lines: number;
} {
  const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
  return {
    overflow: element.scrollWidth - element.clientWidth,
    lines: Math.round(element.getBoundingClientRect().height / lineHeight),
  };
}

test("the menu wraps a long word or URL in a comment's preview and clamps it to two lines, one when resolved", async () => {
  const word = "a".repeat(300);
  const url = `https://auth.example/callback?state=${"a1b2c3d4e5f6".repeat(20)}`;
  const resolvedBody = "b".repeat(300);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskId, taskFolder } = await createTask(
        app,
        page,
        "Read the plan",
      );
      writeTaskDocument(taskFolder, "plan.md", LONG);
      const path = await probedPathOfDocument(page, {
        taskId,
        name: "plan.md",
      });
      for (const body of [word, url]) {
        await createCommentThread(page, { taskId, path, body });
      }
      const resolved = await createCommentThread(page, {
        taskId,
        path,
        body: resolvedBody,
      });
      await resolveCommentThread(page, resolved);
      await openDocument(page, "plan.md");
      await expect(commentsButton(page)).toHaveAccessibleName(
        "Comments, 2 open",
      );

      const menu = await openCommentsMenu(page);
      for (const [text, lines] of [
        [word, 2],
        [url, 2],
        [resolvedBody, 1],
      ] as const) {
        const preview = menu.getByText(text, { exact: true }).last();
        await expect(preview).toBeVisible();
        const shown = await preview.evaluate(linesShown);
        expect(shown.overflow).toBe(0);
        expect(shown.lines).toBe(lines);
      }
    },
    { env: fakeClaude() },
  );
});
