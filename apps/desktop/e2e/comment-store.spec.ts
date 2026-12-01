import { rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import {
  type CreatedTask,
  cleanCreatedTasks,
  createTask,
} from "./created-task.js";
import {
  createCommentThread,
  installHostClientProbe,
  probedCommentThreads,
  probedDocumentPath,
  replyToCommentThread,
  resolveCommentThread,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import { reopenApp } from "./server-screen.js";
import { sidebarTaskRow } from "./sidebar-screen.js";

const PROMPT = "Review the rate limits";

type Paths = { plan: string; review: string };

type Threads = { asked: string; why: string; settled: string };

test.afterEach(() => {
  cleanCreatedTasks();
});

async function writeDocuments(
  page: Page,
  { taskId, taskFolder }: CreatedTask,
): Promise<Paths> {
  writeTaskDocument(taskFolder, "plan.md", "# The plan\n\nThrottle by key.\n");
  writeTaskDocument(taskFolder, "review.md", "# The review\n\nLooks good.\n");
  writeTaskDocument(
    taskFolder,
    "report.html",
    "<!doctype html><title>Report</title><p>Report</p>",
  );
  await installHostClientProbe(page, test.info().outputPath("probe"));
  const pathOf = async (name: string): Promise<string> => {
    let path = "";
    await expect
      .poll(async () => {
        path = await probedDocumentPath(page, taskId, name).catch(() => "");
        return path;
      })
      .not.toBe("");
    return path;
  };
  await pathOf("report.html");
  return { plan: await pathOf("plan.md"), review: await pathOf("review.md") };
}

async function writeThreads(
  page: Page,
  taskId: string,
  { plan, review }: Paths,
): Promise<Threads> {
  const asked = await createCommentThread(page, {
    taskId,
    path: plan,
    body: "Which key?",
  });
  await replyToCommentThread(page, asked, "The API key.");
  const why = await createCommentThread(page, {
    taskId,
    path: plan,
    body: "Say why.",
  });
  const settled = await createCommentThread(page, {
    taskId,
    path: review,
    body: "Agreed.",
  });
  await resolveCommentThread(page, settled);
  return { asked, why, settled };
}

function documentItem(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: name });
}

async function openTaskView(page: Page, taskId: string): Promise<void> {
  await sidebarTaskRow(page, PROMPT).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`, "u"));
}

async function expectOpenComments(page: Page): Promise<void> {
  const openComments = { name: /open comment/u };
  await expect(documentItem(page, "review.md")).toBeVisible();
  await expect(documentItem(page, "report.html")).toBeVisible();
  await expect(
    documentItem(page, "plan.md").getByRole("img", openComments),
  ).toHaveAccessibleName("2 open comments");
  await expect(
    documentItem(page, "review.md").getByRole("img", openComments),
  ).toHaveCount(0);
  await expect(
    documentItem(page, "report.html").getByRole("img", openComments),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "Documents" })
      .getByRole("img", { name: "2 open comments" }),
  ).toHaveCount(2);
}

test("shows the open comments of each document", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app: ElectronApplication) => {
      const page = await app.firstWindow();
      const created = await createTask(app, page, PROMPT);
      await writeThreads(
        page,
        created.taskId,
        await writeDocuments(page, created),
      );

      await openTaskView(page, created.taskId);

      await expectOpenComments(page);
    },
    { env: fakeClaude() },
  );
});

test("keeps the comments across a relaunch with no server", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  try {
    const { taskId, paths, threads } = await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        const created = await createTask(app, page, PROMPT);
        const written = await writeDocuments(page, created);
        return {
          taskId: created.taskId,
          paths: written,
          threads: await writeThreads(page, created.taskId, written),
        };
      },
      { env: fakeClaude(), home: testHome },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await expect(
          page.getByRole("link", { name: "New task" }),
        ).toBeVisible();
        await installHostClientProbe(page, test.info().outputPath("probe"));

        const onPlan = await probedCommentThreads(page, taskId, paths.plan);
        expect(onPlan).toHaveLength(2);
        expect(onPlan).toEqual(
          expect.arrayContaining([
            {
              id: threads.asked,
              resolved: false,
              bodies: ["Which key?", "The API key."],
            },
            { id: threads.why, resolved: false, bodies: ["Say why."] },
          ]),
        );
        expect(await probedCommentThreads(page, taskId, paths.review)).toEqual([
          { id: threads.settled, resolved: true, bodies: ["Agreed."] },
        ]);

        await openTaskView(page, taskId);
        await expectOpenComments(page);
      },
      { env: fakeClaude(), home: testHome },
    );
  } finally {
    rmSync(testHome.home, { recursive: true, force: true });
  }
});
