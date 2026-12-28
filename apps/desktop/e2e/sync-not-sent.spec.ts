import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  createCommentThread,
  installHostClientProbe,
  probedDocumentPath,
  replyToCommentThread,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  comeToTheFront,
  connectedApp,
  openOrganization,
  openSpaceMenu,
  sidebar,
} from "./server-screen.js";
import { showTaskView } from "./session-status-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";
import {
  NOTHING_TO_SEND,
  TestSync,
  type TestSyncScript,
  type TestUnsentItem,
} from "./test-sync.js";

const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const TITLE = "Limit the rate of the public API";
const QUESTION = "Per key, or per route too?";
const SINCE = "2026-11-14T10:00:00.000Z";
const MANY = 120;
const REPLIES = 12;

test.afterEach(() => {
  cleanCreatedTasks();
});

function scripted() {
  const server = new TestServer(test.info().outputPath("test-server"));
  const sync = new TestSync(test.info().outputPath("test-sync"));
  server.write(NORTHWIND);
  sync.write(NOTHING_TO_SEND);
  const play = async (
    page: Page,
    script: Partial<TestSyncScript>,
  ): Promise<void> => {
    sync.write({ ...NOTHING_TO_SEND, ...script });
    await comeToTheFront(page);
  };
  return { env: { ...server.env, ...sync.env }, play };
}

function notSentPage(page: Page): Locator {
  return page.getByRole("region", { name: "Settings" });
}

function commentNotSent(index: number): TestUnsentItem {
  return {
    id: `c${String(index)}`,
    kind: "comment",
    rowId: `c${String(index)}`,
    title: `Question ${String(index)}`,
    reason: "server-error",
    since: SINCE,
    copies: true,
  };
}

for (const theme of ["light", "dark"] as const) {
  test(`what is not sent says so on the item, at the foot of the sidebar and on its page in Settings, in the ${theme} theme`, async () => {
    const { env, play } = scripted();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await connectedApp(app, theme);
        const foot = sidebar(page).locator("footer");
        await page.keyboard.press("Escape");
        const { taskId, path, thread } = await documentWithThread(app, page);
        const place = { taskId, taskTitle: TITLE, since: SINCE };
        await showTaskView(page, TITLE);

        await play(page, {
          unsent: [
            {
              ...place,
              id: "thread",
              kind: "thread",
              rowId: thread,
              threadId: thread,
              path,
              title: QUESTION,
              reason: "server-error",
              copies: true,
            },
            {
              ...place,
              id: "document",
              kind: "document",
              rowId: "document",
              path,
              title: "plan.md",
              reason: "timeout",
            },
            {
              ...place,
              id: "task",
              kind: "task",
              rowId: taskId,
              title: TITLE,
              reason: "too-large",
              retries: false,
              copies: true,
            },
          ],
        });

        await expect(foot.getByText("3 not sent")).toBeVisible();
        const chip = page
          .getByRole("main", { name: "Task" })
          .getByRole("button", { name: "Not sent" });
        const why = page.getByRole("dialog", { name: "Not sent" });
        await chip.focus();
        await page.keyboard.press("Enter");
        await expect(why).toContainText("It is too large to send.");
        await expect(why.getByRole("button", { name: "Retry" })).toBeFocused();
        await expectNoAccessibilityViolations(page, { electron: true });
        await page.keyboard.press("Escape");
        await expect(why).toBeHidden();
        await expect(chip).toBeFocused();

        const count = foot.getByRole("link", { name: "3 not sent" });
        await count.focus();
        await page.keyboard.press("Enter");
        const all = notSentPage(page);
        const changes = all.getByRole("region", { name: TITLE });
        await expect(changes.getByRole("listitem")).toHaveCount(3);
        await expect(
          changes.getByRole("listitem", { name: "The task itself" }),
        ).toContainText("It is too large to send.");
        await expect(
          all.getByRole("button", { name: "Retry all" }),
        ).toBeVisible();
        await expectNoAccessibilityViolations(page, { electron: true });
        await changes.getByRole("link", { name: "Comment on plan.md" }).click();
        await expect(page.getByRole("article")).toContainText(QUESTION);
        await expect(
          page
            .getByRole("status")
            .filter({ hasText: "did not answer in time" }),
        ).toBeVisible();
        await page
          .getByRole("article")
          .getByRole("button", { name: "Not sent" })
          .click();
        await expect(why).toContainText("The server could not save it.");
        await expectNoAccessibilityViolations(page, { electron: true });
        await page.keyboard.press("Escape");

        await openOrganization(app, page);
        const line = page.getByRole("group", { name: "Not sent" });
        await expect(line).toContainText(
          "3 changes have not reached your team.",
        );
        await expectNoAccessibilityViolations(page, { electron: true });
        await line.getByRole("link", { name: "See why" }).click();
        await expect(changes.getByRole("listitem")).toHaveCount(3);

        await play(page, {});
        await expect(all).toContainText("Everything is sent");
        await expectNoAccessibilityViolations(page, { electron: true });
        await page.keyboard.press("Escape");
        await expect(foot.getByText("Synced")).toBeAttached();

        await openOrganization(app, page);
        await expect(line).toBeHidden();
        await play(page, { live: false });
        await expect(
          page.getByText("Your team’s changes still arrive"),
        ).toBeVisible();
        await expectNoAccessibilityViolations(page, { electron: true });

        await page.keyboard.press("Escape");
        await expect(foot.getByText("Live updates off")).toBeVisible();
        await play(page, {});
        await expect(foot.getByText("Synced")).toBeVisible();
      },
      { env },
    );
  });
}

async function documentWithThread(
  app: ElectronApplication,
  page: Page,
): Promise<{ taskId: string; path: string; thread: string }> {
  const { taskId, taskFolder } = await createTask(app, page, TITLE);
  writeTaskDocument(taskFolder, "plan.md", "# The plan\n\nShort.\n");
  await installHostClientProbe(page, test.info().outputPath("probe"));
  let path = "";
  await expect
    .poll(async () => {
      path = await probedDocumentPath(page, taskId, "plan.md").catch(() => "");
      return path;
    })
    .not.toBe("");
  const thread = await createCommentThread(page, {
    taskId,
    path,
    body: QUESTION,
  });
  return { taskId, path, thread };
}

test("a reply not sent opens on itself, however tall its thread is", async () => {
  const { env, play } = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      const { taskId, path, thread } = await documentWithThread(app, page);
      let last = "";
      for (let index = 1; index <= REPLIES; index += 1) {
        last = await replyToCommentThread(
          page,
          thread,
          `Reply ${String(index)}\n${"One more line.\n".repeat(4)}`,
        );
      }
      await showTaskView(page, TITLE);
      await play(page, {
        unsent: [
          {
            id: "last",
            kind: "comment",
            rowId: last,
            taskId,
            taskTitle: TITLE,
            threadId: thread,
            path,
            title: "The last reply",
            reason: "server-error",
            since: SINCE,
            copies: true,
          },
        ],
      });
      await expect(sidebar(page).getByText("1 not sent")).toBeVisible();

      await sidebar(page).getByRole("link", { name: "1 not sent" }).click();
      await notSentPage(page)
        .getByRole("link", { name: "Comment on plan.md" })
        .click();

      await expect(
        page.getByRole("article").getByRole("button", { name: "Not sent" }),
      ).toBeInViewport();
    },
    { env },
  );
});

test("the foot of the sidebar opens the page, a long list shows fifty changes at a time, and a server that saves nothing says so above what failed", async () => {
  const { env, play } = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      const all = notSentPage(page);
      const rows = all.getByRole("listitem");

      await play(page, {
        unsent: Array.from({ length: MANY }, (_item, index) =>
          commentNotSent(index),
        ),
      });
      await sidebar(page)
        .locator("footer")
        .getByRole("link", { name: "99+ not sent" })
        .click();
      await expect(rows).toHaveCount(50);
      await expect(all).toContainText("50 of 120 shown");
      await all.getByRole("button", { name: "Show more" }).click();
      await all.getByRole("button", { name: "Show more" }).click();
      await expect(rows).toHaveCount(MANY);
      await expect(all.getByRole("button", { name: "Show more" })).toBeHidden();
      await expect
        .poll(() =>
          all.evaluate((settings) => {
            settings.scrollTo(0, settings.scrollHeight);
            const last = [...settings.querySelectorAll("li")].at(-1);
            return (
              settings.getBoundingClientRect().bottom -
              (last?.getBoundingClientRect().bottom ?? 0)
            );
          }),
        )
        .toBeGreaterThan(48);

      await play(page, {
        waiting: 10,
        trouble: true,
        unsent: [commentNotSent(1), commentNotSent(2)],
      });
      await expect(all).toContainText("The server has trouble saving");
      await expect(all).toContainText("10 more changes wait on this device.");
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText("The server could not save it.");
      await expectNoAccessibilityViolations(page, { electron: true });
      await page.keyboard.press("Escape");
      await expect(
        sidebar(page).locator("footer").getByText("12 not sent"),
      ).toBeVisible();
    },
    { env },
  );
});

test("a document over the limit of the organization is listed with its size until it is smaller, while the rest goes up", async () => {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write({
    ...NORTHWIND,
    documents: { keptKinds: ["markdown"], maxBytes: 2048 },
  });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      const { taskFolder } = await createTask(app, page, TITLE);
      writeTaskDocument(taskFolder, "report.md", "# Report\n".repeat(400));
      const foot = sidebar(page).locator("footer");
      await foot.getByRole("link", { name: "1 not sent" }).click();
      const row = notSentPage(page).getByRole("listitem", {
        name: "report.md",
      });
      await expect(row).toContainText("over the 2 kB Northwind keeps");
      await expect(row.getByRole("button")).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });
      await row.getByRole("link", { name: "Open report.md" }).click();
      await expect(
        page.getByText("Not shared: larger than 2 kB"),
      ).toBeVisible();

      writeTaskDocument(taskFolder, "report.md", "# Report\n");
      await expect(foot.getByText("1 not sent")).toBeHidden();
      await expect(foot.getByText("Synced")).toBeAttached();
    },
    { env: server.env },
  );
});

test("Personal says on the switcher and in its menu that an organization could not send", async () => {
  const { env, play } = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.keyboard.press("Escape");
      await play(page, { unsent: [commentNotSent(1)] });
      const count = sidebar(page).getByRole("link", { name: "1 not sent" });
      await expect(count).toBeVisible();
      const menu = await openSpaceMenu(page, "Northwind");
      await play(page, {
        unsentElsewhere: [{ orgId: NORTHWIND_ID, count: 1 }],
      });
      await menu.getByRole("menuitemradio", { name: "Personal" }).click();

      await expect(count).toBeHidden();
      await expect(
        sidebar(page).getByRole("img", { name: "Not sent in another space" }),
      ).toBeVisible();
      const spaces = await openSpaceMenu(page, "Personal");
      await expect(
        spaces.getByRole("menuitemradio", { name: /^Northwind/u }),
      ).toContainText("1 not sent");
      await expectNoAccessibilityViolations(page, { electron: true });
    },
    { env },
  );
});
