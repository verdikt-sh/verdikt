import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  commentOnDocument,
  focusSession,
  sessionScreen,
} from "./comments-screen.js";
import { conversationFilesOf } from "./conversation-files.js";
import {
  cleanCreatedTasks,
  createTask,
  type CreatedTask,
} from "./created-task.js";
import { withApp } from "./launch-app.js";
import { taskPanel, writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  ORGANIZATION,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { homeOf } from "./script-tasks.js";
import { seedArchivedTasks } from "./seed-tasks.js";
import {
  moveToOrganization,
  openApp,
  reopenApp,
  openOrganization,
} from "./server-screen.js";
import {
  argumentAfter,
  nextClaudeStart,
  openSessionView,
} from "./session-screen.js";
import { typeHook } from "./session-status-screen.js";
import {
  idsOf,
  leaveSettings,
  memberOf,
  organisationOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Throttle the tokens";
const OTHER_TITLE = "Ship the export";
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const QUOTE = "throttle every token";
const IN_THE_REPO = "marker-in-a-repository-file-7f3a";
const IN_THE_TERMINAL = "marker-in-the-terminal-91c4";
const IN_THE_CONVERSATION = "marker-in-the-conversation-d25e";
const PRIVATE = [IN_THE_REPO, IN_THE_TERMINAL, IN_THE_CONVERSATION];
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const REPORT = "<!doctype html><title>Report</title><p>Tokens throttled.</p>";
const SCREENSHOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const SPEC =
  "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";
const DOCUMENTS = [
  "task.md",
  "plan.md",
  "report.html",
  "screenshot.png",
  "spec.pdf",
];
const KEEPS_NO_PDF = {
  keptKinds: ["markdown", "html", "image"],
  maxBytes: 25 * 1024 * 1024,
};
const SEEDED = 450;
const UPLOADS_A_LOT = 240_000;
const CONVERSATIONS = "conversations/";
const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

test("a task and its comments written solo and moved into the organisation go up under its ids, keeping their own, and nothing private goes with them but the author's own copy of the conversation", async () => {
  test.setTimeout(UPLOADS_A_LOT);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");

    const { taskIds } = await withApp(
      userData,
      async (app) => {
        const page = await openApp(app, "light");
        const created = await createTask(app, page, TITLE);
        await openSessionView(page, created, TITLE);
        const conversation = conversationFilesOf({
          home: await homeOf(app),
          worktree: created.worktree,
          userData,
          sessionId: created.sessionId,
          conversationId: argumentAfter(
            (await nextClaudeStart(0)).args,
            "--session-id",
          ),
        }).file;
        await expect.poll(() => existsSync(conversation)).toBe(true);
        appendFileSync(
          conversation,
          `${JSON.stringify({ type: "user", message: IN_THE_CONVERSATION })}\n`,
        );
        writeFileSync(join(created.worktree, "notes.txt"), IN_THE_REPO);
        writeTaskDocument(created.taskFolder, "plan.md", PLAN);
        await commentOnDocument(page, {
          taskId: created.taskId,
          name: "plan.md",
          quotes: [QUOTE],
        });
        await focusSession(page);
        await page.keyboard.type(IN_THE_TERMINAL);
        await page.keyboard.press("Enter");
        await expect(sessionScreen(page)).toContainText(IN_THE_TERMINAL);

        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        await moveToOrganization(page, {
          title: TITLE,
          organization: ORGANIZATION,
        });
        const other = await createTask(app, page, OTHER_TITLE);
        await expect(syncStatus(page)).toHaveText("Synced");
        await keepConversation(page, { server, created, conversation });
        await expectOnlyDocumentsIn(
          server,
          documentTextsIn(created.taskFolder, other.taskFolder),
        );
        return { taskIds: [created.taskId, other.taskId] };
      },
      KEEPS_A_CONVERSATION,
    );

    const dump = await server.dump();
    const organisation = organisationOf(dump);
    const member = memberOf(dump, OWNER.email);
    const tasks = rowsOf(dump, "task");
    const threads = rowsOf(dump, "comment_thread");
    const comments = rowsOf(dump, "comment");
    const [taskId] = taskIds;
    expect(idsOf(tasks).toSorted()).toEqual(taskIds.toSorted());
    expect(threads.map((row) => row.task_id)).toEqual([taskId]);
    expect(comments.map((row) => row.thread_id)).toEqual(idsOf(threads));
    for (const row of [...tasks, ...threads, ...comments]) {
      expect(row).toMatchObject({ org_id: organisation, owner: member });
    }
    const everything = JSON.stringify(dump);
    expect(everything).not.toContain(IN_THE_REPO);
    expect(everything).not.toContain(IN_THE_TERMINAL);
    expect(everything).not.toContain(IN_THE_CONVERSATION);
    const copies = await server.conversationCopies();
    expect(copies).not.toHaveLength(0);
    for (const copy of copies) {
      expect(copy).toMatchObject({ org_id: organisation, owner: member });
    }
    expect(
      copies.some((copy) =>
        server
          .copyContent(String(copy.id))
          .toString("utf8")
          .includes(IN_THE_CONVERSATION),
      ),
    ).toBe(true);

    const memberToken = await server.accept(
      await server.createInvitation(ownerToken),
      MEMBER,
    );
    const pulled = await server.pullAs(memberToken);
    for (const marker of PRIVATE) {
      expect(pulled).not.toContain(marker);
    }
    for (const copy of copies) {
      expect(pulled).not.toContain(String(copy.id));
    }
  });
});

async function keepConversation(
  page: Page,
  {
    server,
    created,
    conversation,
  }: { server: RealServer; created: CreatedTask; conversation: string },
): Promise<void> {
  await openSessionView(page, created, TITLE);
  await expectTerminalText(page, "fake claude");
  await focusSession(page);
  await typeHook(page, "Stop");
  await expect
    .poll(async () => {
      const copies = await server.conversationCopies();
      return copies.map((copy) =>
        server.copyContent(String(copy.id)).equals(readFileSync(conversation)),
      );
    })
    .toContain(true);
}

function documentTextsIn(...taskFolders: string[]): string[] {
  return taskFolders.flatMap((folder) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(?:md|html)$/u.test(entry.name))
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8")),
  );
}

function documentBlobsOf(server: RealServer): string[] {
  return server
    .blobs()
    .filter((key) => !key.startsWith(CONVERSATIONS))
    .map((key) => server.blobContent(key))
    .toSorted();
}

async function expectOnlyDocumentsIn(
  server: RealServer,
  documents: string[],
): Promise<void> {
  expect(documents).not.toHaveLength(0);
  const expected = [...new Set(documents)].toSorted();
  await expect.poll(() => documentBlobsOf(server)).toEqual(expected);
  const blobs = documentBlobsOf(server);
  for (const blob of blobs) {
    for (const marker of PRIVATE) {
      expect(blob).not.toContain(marker);
    }
  }
}

function listedDocument(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: name });
}

function hashOf(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

test("the documents of a task moved into the organisation go up with it, an image and a PDF with them, their content kept by its hash, and no other file of the task folder or the repository", async () => {
  test.setTimeout(UPLOADS_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");

    const { created, hashes, contents } = await withApp(
      userData,
      async (app) => {
        const page = await openApp(app, "light");
        const task = await createTask(app, page, TITLE);
        writeTaskDocument(task.taskFolder, "plan.md", PLAN);
        writeTaskDocument(task.taskFolder, "report.html", REPORT);
        writeFileSync(join(task.taskFolder, "screenshot.png"), SCREENSHOT);
        writeTaskDocument(task.taskFolder, "spec.pdf", SPEC);
        writeTaskDocument(task.taskFolder, "notes.ts", "export {};\n");
        writeTaskDocument(task.taskFolder, "run.log", IN_THE_TERMINAL);
        writeFileSync(join(task.worktree, "draft.md"), IN_THE_REPO);

        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        await moveToOrganization(page, {
          title: TITLE,
          organization: ORGANIZATION,
        });
        await expect
          .poll(async () => rowsOf(await server.dump(), "document").length)
          .toBe(DOCUMENTS.length);
        return {
          created: task,
          hashes: DOCUMENTS.map((name) =>
            hashOf(join(task.taskFolder, name)),
          ).toSorted(),
          contents: DOCUMENTS.map((name) =>
            readFileSync(join(task.taskFolder, name), "utf8"),
          ),
        };
      },
    );

    const dump = await server.dump();
    const documents = rowsOf(dump, "document");
    const files = DOCUMENTS.map((name) => join(created.taskFolder, name));
    expect(
      documents
        .map((row) => row.path)
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(files.map((file) => relative(created.worktree, file)).toSorted());
    for (const row of documents) {
      expect(row).toMatchObject({
        task_id: created.taskId,
        org_id: organisationOf(dump),
        owner: memberOf(dump, OWNER.email),
      });
    }
    expect(
      documents
        .map((row) => row.content_hash)
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(hashes);
    expect(server.blobs().map((key) => key.split("/").at(-1))).toEqual(hashes);
    const everything = JSON.stringify(dump);
    expect(everything).not.toContain(IN_THE_REPO);
    expect(everything).not.toContain(IN_THE_TERMINAL);
    await expectOnlyDocumentsIn(server, contents);
  });
});

test("a PDF the organisation's server does not keep stays on the device, marked Not shared in the list and the reader, while the rest of the task goes up", async () => {
  test.setTimeout(UPLOADS_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    await server.keepDocuments(KEEPS_NO_PDF);
    const userData = test.info().outputPath("user-data");

    const pdfHash = await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      const task = await createTask(app, page, TITLE);
      writeTaskDocument(task.taskFolder, "plan.md", PLAN);
      writeFileSync(join(task.taskFolder, "screenshot.png"), SCREENSHOT);
      writeTaskDocument(task.taskFolder, "spec.pdf", SPEC);

      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      await moveToOrganization(page, {
        title: TITLE,
        organization: ORGANIZATION,
      });
      await expect
        .poll(async () => rowsOf(await server.dump(), "document").length)
        .toBe(3);

      const notShared = `Not shared: PDFs are not kept by ${ORGANIZATION}`;
      await expect(
        listedDocument(page, "spec.pdf").getByTitle(notShared),
      ).toHaveText("Not shared");
      await expect(
        listedDocument(page, "plan.md").getByText("Not shared"),
      ).toHaveCount(0);
      await listedDocument(page, "spec.pdf").getByRole("link").click();
      await expect(
        taskPanel(page).getByRole("status").filter({ hasText: notShared }),
      ).toBeVisible();
      return hashOf(join(task.taskFolder, "spec.pdf"));
    });
    await withApp(userData, async (app) => {
      const page = await reopenApp(app);
      await expect(syncStatus(page)).toHaveText("Synced");
    });

    const documents = rowsOf(await server.dump(), "document");
    expect(
      documents
        .map((row) => String(row.path).split("/").at(-1) ?? "")
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(["plan.md", "screenshot.png", "task.md"]);
    expect(server.blobs().map((key) => key.split("/").at(-1))).not.toContain(
      pdfHash,
    );
  });
});

test("an upload cut by a quit resumes where it stopped at the next launch, and sends every task once", async () => {
  test.setTimeout(UPLOADS_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      await openApp(app, "light");
    });
    const organisation = await server.dump();
    const seeded = seedArchivedTasks(userData, {
      count: SEEDED,
      titleOf: (index) => `Archived task ${String(index + 1)}`,
      writtenIn: {
        orgId: organisationOf(organisation),
        owner: memberOf(organisation, OWNER.email),
      },
    });

    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();
      await leaveSettings(page);
      await expect(syncStatus(page)).toContainText("Uploading");
      await server.stop();
    });

    const cut = rowsOf(await server.dump(), "task");
    expect(cut.length).toBeLessThan(SEEDED);

    await server.restart();
    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await expect(syncStatus(page)).toHaveText("Synced");
    });

    const tasks = rowsOf(await server.dump(), "task");
    expect(idsOf(tasks).toSorted()).toEqual(seeded.toSorted());
  });
});
