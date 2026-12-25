import { CommentService } from "@repo/core/modules/comment/comment.service";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  deleteComment,
  pullTheirThread,
  replyInThread,
  resolveTheirThread,
  resolveThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  documentRowsOf,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { recordFlowConversation } from "@repo/core/test-utils/flow-testing";
import {
  bootOrganisations,
  forgetDocumentSettings,
  NORTHWIND_ID,
  type OrganisationBed,
  type OrganisationTables,
  organisationTables,
  pullPage,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONVERSATION = documentTaskId(1);
const ORDINARY = documentTaskId(2);
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0010";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000c0011";
const THEIR_THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0020";
const REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000c0021";
const LATER_REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000c0022";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";

describe("the flow conversations an earlier version shared", () => {
  let bed: OrganisationBed;
  let tables: OrganisationTables;

  beforeEach(async () => {
    bed = await bootOrganisations({ features: [TASK_ACTIVITY_FEATURE] });
    tables = organisationTables(bed);
  });

  afterEach(async () => {
    await bed.close();
  });

  function pushedIds(name: string): string[] {
    return pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name });
  }

  function deletedRows(name: string, from = 0): string[] {
    return bed.pushed
      .slice(from)
      .flatMap(({ batch }) =>
        batch.mutations
          .filter(
            (mutation) =>
              mutation.name === name &&
              "deletedAt" in mutation.args &&
              mutation.args.deletedAt !== null,
          )
          .map(({ args }) => String(args.id)),
      );
  }

  async function shared(): Promise<void> {
    await bed.connect();
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/plan.md`,
      "# Plan",
    );
    await bed.shareable.scan(CONVERSATION);
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: CONVERSATION,
      path: PLAN,
      commentIds: [COMMENT_ID],
    });
    await vi.waitFor(() => {
      expect(pushedIds("task.save")).toEqual(
        expect.arrayContaining([CONVERSATION, ORDINARY]),
      );
      expect(pushedIds("comment.save")).toContain(COMMENT_ID);
      expect(new Set(pushedIds("document.save")).size).toBe(3);
    });
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/design.pdf`,
      "%PDF-1.7",
    );
    await bed.shareable.scan(CONVERSATION);
    await recordFlowConversation(bed.module, CONVERSATION);
  }

  async function startedAgain(): Promise<void> {
    forgetDocumentSettings(bed, NORTHWIND_ID);
    await bed.module.get(SyncLeaveService).resume();
    await bed.engine.wake(NORTHWIND_ID);
  }

  it("takes them back from the organisation with their comments, documents and activity, and keeps them here, in Personal", async () => {
    await shared();
    const documents = await documentRowsOf(bed, CONVERSATION);
    expect(documents.map(({ path }) => path)).toContain(
      ".verdikt/tasks/fix-the-login/design.pdf",
    );

    await startedAgain();

    await vi.waitFor(() => {
      expect(deletedRows("taskActivity.save")).toEqual([CONVERSATION]);
    });
    expect(deletedRows("task.save")).toEqual([CONVERSATION]);
    expect(deletedRows("commentThread.save")).toEqual([THREAD_ID]);
    expect(deletedRows("comment.save")).toEqual([COMMENT_ID]);
    expect(deletedRows("document.save").toSorted()).toEqual(
      documents.map(({ id }) => id).toSorted(),
    );

    const { orgId, owner } = await bed.personal();
    await expect(
      bed.module.get(TaskService).ownerOf(CONVERSATION),
    ).resolves.toEqual({ orgId, owner });
    await expect(
      tables.comments
        .selectFrom("comment")
        .select(["org_id", "owner", "deleted_at"])
        .where("id", "=", COMMENT_ID)
        .execute(),
    ).resolves.toEqual([{ org_id: orgId, owner, deleted_at: null }]);
    await expect(
      bed.module.get(TaskService).ownerOf(ORDINARY),
    ).resolves.toMatchObject({ orgId: NORTHWIND_ID });
    await expect(
      tables.activities
        .selectFrom("task_activity")
        .select("org_id")
        .where("id", "=", CONVERSATION)
        .execute(),
    ).resolves.toEqual([]);
  });

  it("sends no text of what it takes back: no title, path, quoted passage nor comment", async () => {
    await shared();
    const asked = bed.pushed.length;

    await startedAgain();
    await vi.waitFor(() => {
      expect(deletedRows("taskActivity.save")).toEqual([CONVERSATION]);
    });

    const sent = bed.pushed
      .slice(asked)
      .flatMap(({ batch }) => batch.mutations)
      .filter(({ args }) => "deletedAt" in args && args.deletedAt !== null);
    const ofName = (name: string) =>
      sent.filter((mutation) => mutation.name === name);
    const anchor = { unit: "block", exact: "…", prefix: null, suffix: null };
    expect(ofName("task.save")).toMatchObject([
      { args: { title: "…", repoName: "…", repoRemote: null, branch: null } },
    ]);
    expect(ofName("commentThread.save")).toMatchObject([
      { args: { path: "….md", anchor } },
    ]);
    expect(ofName("comment.save")).toMatchObject([{ args: { body: "" } }]);
    expect(
      new Set(
        ofName("document.save").map(({ args }) =>
          "path" in args ? args.path : null,
        ),
      ),
    ).toEqual(new Set(["…"]));
  });

  it("asks for it once, and keeps asking until the server answered", async () => {
    await shared();
    await bed.module.get(SyncLeaveService).resume();
    await expect(
      tables.sync.selectFrom("sync_withdrawal").select("name").execute(),
    ).resolves.not.toEqual([]);

    await bed.engine.wake(NORTHWIND_ID);
    await vi.waitFor(async () => {
      await expect(
        tables.sync.selectFrom("sync_withdrawal").select("name").execute(),
      ).resolves.toEqual([]);
    });
    const asked = bed.pushed.length;
    await startedAgain();

    expect(deletedRows("task.save", asked)).toEqual([]);
  });

  it("takes back my replies in a colleague's thread, leaves the colleague's thread alone, and sends nothing I add to it later", async () => {
    await shared();
    const { owner: me } = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    await pullTheirThread(bed.module, {
      orgId: NORTHWIND_ID,
      owner: me,
      threadId: THEIR_THREAD_ID,
      taskId: CONVERSATION,
    });
    const reply = (id: string) =>
      replyInThread(bed.commands, {
        threadId: THEIR_THREAD_ID,
        commentId: id,
      });
    await reply(REPLY_ID);
    await vi.waitFor(() => {
      expect(pushedIds("comment.save")).toContain(REPLY_ID);
    });

    await startedAgain();
    await vi.waitFor(() => {
      expect(deletedRows("comment.save").toSorted()).toEqual([
        COMMENT_ID,
        REPLY_ID,
      ]);
    });
    expect(deletedRows("commentThread.save")).toEqual([THREAD_ID]);

    const asked = bed.pushed.length;
    await reply(LATER_REPLY_ID);
    await resolveThread(bed.commands, THEIR_THREAD_ID);
    await bed.engine.wake(NORTHWIND_ID);

    expect(bed.pushed.slice(asked)).toEqual([]);
    const { orgId, owner } = await bed.personal();
    await expect(
      tables.comments
        .selectFrom("comment")
        .select(["id", "org_id", "owner", "deleted_at"])
        .where("thread_id", "=", THEIR_THREAD_ID)
        .orderBy("id")
        .execute(),
    ).resolves.toEqual(
      [REPLY_ID, LATER_REPLY_ID].map((id) => ({
        id,
        org_id: orgId,
        owner,
        deleted_at: null,
      })),
    );
    const threads = await bed.module
      .get(CommentService)
      .threadsOf(CONVERSATION);
    expect(
      threads.find(({ id }) => id === THEIR_THREAD_ID)?.resolvedAt,
    ).toBeInstanceOf(Date);
  });

  it("takes back a comment deleted here too, whose deletion may never have reached the server", async () => {
    await shared();
    await replyInThread(bed.commands, {
      threadId: THREAD_ID,
      commentId: REPLY_ID,
    });
    await deleteComment(bed.commands, {
      threadId: THREAD_ID,
      commentId: REPLY_ID,
    });
    await vi.waitFor(() => {
      expect(deletedRows("comment.save")).toEqual([REPLY_ID]);
    });
    const asked = bed.pushed.length;

    await startedAgain();

    await vi.waitFor(() => {
      expect(deletedRows("comment.save", asked).toSorted()).toEqual([
        COMMENT_ID,
        REPLY_ID,
      ]);
    });
  });

  it("drops what still waited of a conversation as it withdraws it, before the task is given back", async () => {
    await shared();
    await tables.comments
      .insertInto("comment_outbox")
      .values([
        {
          org_id: NORTHWIND_ID,
          kind: "comment",
          row_id: COMMENT_ID,
          revision: 1,
        },
        {
          org_id: NORTHWIND_ID,
          kind: "thread",
          row_id: THREAD_ID,
          revision: 1,
        },
      ])
      .execute();
    await bed.goOffline();
    await bed.server.check(NORTHWIND_ID);
    const { owner } = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    await resolveTheirThread(bed.module, {
      orgId: NORTHWIND_ID,
      owner,
      threadId: THEIR_THREAD_ID,
      taskId: ORDINARY,
    });
    await expect(
      tables.comments
        .selectFrom("comment_resolution_outbox")
        .select("thread_id")
        .execute(),
    ).resolves.toEqual([{ thread_id: THEIR_THREAD_ID }]);
    await tables.comments
      .updateTable("member_comment_thread")
      .set({ task_id: CONVERSATION })
      .execute();
    vi.spyOn(
      bed.module.get(TaskService),
      "returnToPersonal",
    ).mockRejectedValueOnce(new Error("disk I/O error"));

    await bed.module.get(SyncLeaveService).resume();

    await expect(
      tables.comments.selectFrom("comment_outbox").selectAll().execute(),
    ).resolves.toEqual([]);
    await expect(
      tables.comments
        .selectFrom("comment_resolution_outbox")
        .selectAll()
        .execute(),
    ).resolves.toEqual([]);
  });

  it("keeps everything here when the server sends the withdrawal back", async () => {
    await shared();
    const { owner: me } = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    await pullTheirThread(bed.module, {
      orgId: NORTHWIND_ID,
      owner: me,
      threadId: THEIR_THREAD_ID,
      taskId: CONVERSATION,
    });
    await replyInThread(bed.commands, {
      threadId: THEIR_THREAD_ID,
      commentId: REPLY_ID,
    });
    await startedAgain();
    const before = await bed.module.get(CommentService).threadsOf(CONVERSATION);
    expect(before.map(({ id }) => id)).toEqual(
      expect.arrayContaining([THREAD_ID, THEIR_THREAD_ID]),
    );

    const at = "2027-01-01T10:00:00.000Z";
    const deleted = { owner: me, visibility: "organization", deletedAt: at };
    await pullPage(bed, [
      ...[
        [COMMENT_ID, THREAD_ID],
        [REPLY_ID, THEIR_THREAD_ID],
      ].map(([id, threadId]) => ({
        table: "comment" as const,
        row: {
          ...deleted,
          id,
          threadId,
          body: "",
          createdAt: at,
          updatedAt: at,
          editedAt: null,
        },
      })),
      {
        table: "comment_thread",
        row: {
          ...deleted,
          id: THREAD_ID,
          createdAt: at,
          updatedAt: at,
          taskId: CONVERSATION,
          path: PLAN,
          anchor: { unit: "block", exact: "t", prefix: null, suffix: null },
          resolvedAt: null,
          resolvedBy: null,
        },
      },
    ]);

    await expect(
      bed.module.get(CommentService).threadsOf(CONVERSATION),
    ).resolves.toEqual(before);
  });

  it("keeps the task here when its withdrawal comes back before it could be given back to Personal", async () => {
    await shared();
    const { owner: me } = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    vi.spyOn(
      bed.module.get(TaskService),
      "returnToPersonal",
    ).mockRejectedValueOnce(new Error("disk I/O error"));
    await startedAgain();

    const at = "2027-01-01T10:00:00.000Z";
    await pullPage(bed, [
      {
        table: "task",
        row: {
          id: CONVERSATION,
          owner: me,
          visibility: "organization",
          createdAt: at,
          updatedAt: at,
          deletedAt: at,
          title: "…",
          repoName: "…",
          repoRemote: null,
          branch: null,
          position: 1,
          state: "on",
          pinned: false,
          archivedAt: null,
          archivedDocuments: null,
        },
      },
    ]);
    await bed.module.get(SyncLeaveService).resume();

    const { orgId, owner } = await bed.personal();
    await expect(
      bed.module.get(TaskService).ownerOf(CONVERSATION),
    ).resolves.toEqual({ orgId, owner });
    await expect(
      bed.module.get(TaskService).titleOf(CONVERSATION),
    ).resolves.toBe("Fix the login");
  });

  it("keeps the withdrawals of more rows than one statement can take", async () => {
    await bed.connect();
    const writer = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    const at = bed.clock.now();
    const rows = Array.from({ length: 6000 }, (_, index) => ({
      id: `comment-${index}`,
      updatedAt: at.toISOString(),
    }));

    await bed.module
      .get(SyncWithdrawalOutboxService)
      .keep(writer, { name: "comment.save", rows, at });

    const kept = await tables.sync
      .selectFrom("sync_withdrawal")
      .select("row_id")
      .execute();
    expect(kept).toHaveLength(rows.length);
  });

  it("asks no more for a document the server refused to give back", async () => {
    await bed.connect();
    const writer = await bed.preferences.writeIdentity(
      bed.clock.now(),
      NORTHWIND_ID,
    );
    const at = bed.clock.now();
    await bed.module.get(SyncWithdrawalOutboxService).keep(writer, {
      name: "document.save",
      rows: [{ id: "document-1", updatedAt: at.toISOString() }],
      at,
    });
    const outboxes = bed.module.get(SyncOutboxesService);
    const outbox = outboxes.of("displayed");
    const [entry] = await outbox.outboxPage(writer, 10);

    await outboxes.refused(writer, {
      outbox,
      sent: [{ id: "document-1", revision: entry?.revision ?? -1 }],
    });

    expect(entry?.args.id).toBe("document-1");
    await expect(outbox.outboxPage(writer, 10)).resolves.toEqual([]);
  });

  it("reads the withdrawals once while there is none, however often the sync runs", async () => {
    await bed.connect();
    const read = vi.spyOn(tables.sync, "selectFrom");
    const removed = vi.spyOn(tables.sync, "deleteFrom");

    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await bed.engine.wake(NORTHWIND_ID);
    await vi.waitFor(() => {
      expect(pushedIds("task.save")).toEqual(
        expect.arrayContaining([CONVERSATION, ORDINARY]),
      );
    });

    const asked = [...read.mock.calls, ...removed.mock.calls].filter(
      ([table]) => table === "sync_withdrawal",
    );
    expect(asked).toEqual([]);
  });

  it("sends nothing of a Personal task, its comments and documents included", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/plan.md`,
      "# Plan",
    );
    await bed.shareable.scan(CONVERSATION);
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: CONVERSATION,
      path: PLAN,
      commentIds: [COMMENT_ID],
    });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toContain(ORDINARY);
    });
    await startedAgain();

    const ids = bed.pushed.flatMap(({ batch }) =>
      batch.mutations.flatMap(({ args }) => [
        String(args.id),
        "taskId" in args ? String(args.taskId) : "",
      ]),
    );
    expect(ids).toContain(ORDINARY);
    expect(ids).not.toContain(CONVERSATION);
    expect(ids).not.toContain(THREAD_ID);
    expect(ids).not.toContain(COMMENT_ID);
  });
});
