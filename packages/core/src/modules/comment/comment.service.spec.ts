import { ofType } from "@nestjs/cqrs";
import {
  type SyncOutbox,
  syncOutboxNamed,
} from "@repo/core/libs/sync/sync-outbox";
import { DocumentsSetAsideEvent } from "@repo/core/modules/checkpoint/domain/checkpoint/documents-set-aside.event";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import {
  CommentService,
  type RemoteCommentRows,
} from "@repo/core/modules/comment/comment.service";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentsPulledEvent } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  createTaskOwnedBy,
  deleteComment,
  sharedTasks,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { queriesOn } from "@repo/core/test-utils/query-count";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import type { SyncMutationName } from "@repo/server-contract/sync.contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c2";
const PATH = ".verdikt/tasks/rate-limit/plan.md";
const AT = new Date("2026-11-23T10:00:00.000Z");

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe("CommentService", () => {
  let bed: TaskCreationBed;
  let comments: CommentService;

  beforeEach(async () => {
    bed = await bootComments();
    comments = bed.module.get(CommentService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  const BOTH_TASKS = { taskIds: [COMMENT_TASK_ID, OTHER_TASK_ID] };

  async function waiting(): Promise<unknown[]> {
    return db()
      .selectFrom("comment_outbox")
      .select(["kind", "row_id"])
      .orderBy("row_id")
      .execute();
  }

  function db(): CommentDb {
    return bed.module.get<symbol, CommentDb>(COMMENT_DB);
  }

  function outbox(name: SyncMutationName): SyncOutbox {
    return syncOutboxNamed(comments.syncOutboxes(), name);
  }

  it("counts nothing before the first comment", async () => {
    await expect(comments.count(BOTH_TASKS)).resolves.toBe(0);
  });

  it("counts the live comments of the live threads of every task", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11), id(12)],
    });
    await writeCommentThread(bed.commands, {
      threadId: id(20),
      taskId: OTHER_TASK_ID,
      path: PATH,
      commentIds: [id(21), id(22)],
    });
    await deleteComment(bed.commands, { threadId: id(20), commentId: id(22) });
    await writeCommentThread(bed.commands, {
      threadId: id(30),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(31)],
    });
    await deleteComment(bed.commands, { threadId: id(30), commentId: id(31) });

    await expect(comments.count(BOTH_TASKS)).resolves.toBe(3);
  });

  it("counts only the comments of the tasks it is given", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11), id(12)],
    });
    await writeCommentThread(bed.commands, {
      threadId: id(20),
      taskId: OTHER_TASK_ID,
      path: PATH,
      commentIds: [id(21)],
    });

    await expect(comments.count({ taskIds: [OTHER_TASK_ID] })).resolves.toBe(1);
    await expect(comments.count({ taskIds: [] })).resolves.toBe(0);
  });

  it("leaves out the comments of a deleted thread, even one still live", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11), id(12)],
    });
    await bed.module
      .get<symbol, CommentDb>(COMMENT_DB)
      .updateTable("comment_thread")
      .set({ deleted_at: AT })
      .where("id", "=", id(10))
      .execute();

    await expect(comments.count(BOTH_TASKS)).resolves.toBe(0);
  });

  it("gives the live threads of one task with the comments they show", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11), id(12)],
    });
    await deleteComment(bed.commands, { threadId: id(10), commentId: id(12) });
    await writeCommentThread(bed.commands, {
      threadId: id(20),
      taskId: OTHER_TASK_ID,
      path: PATH,
      commentIds: [id(21)],
    });

    const threads = await comments.threadsOf(COMMENT_TASK_ID);

    expect(
      threads.map(({ id: threadId, path }) => ({ threadId, path })),
    ).toEqual([{ threadId: id(10), path: PATH }]);
    expect(
      threads[0]?.comments.map(({ id: commentId, deleted }) => ({
        commentId,
        deleted,
      })),
    ).toEqual([{ commentId: id(11), deleted: false }]);
    await expect(comments.threadsOf(id(99))).resolves.toEqual([]);
  });

  it("moves the threads of a document to another path, and nothing else", async () => {
    const kept = ".verdikt/runs/r1/try/careful/plan.md";
    for (const [index, taskId, path] of [
      [10, COMMENT_TASK_ID, kept],
      [20, COMMENT_TASK_ID, "notes.md"],
      [30, OTHER_TASK_ID, kept],
    ] as const) {
      await writeCommentThread(bed.commands, {
        threadId: id(index),
        taskId,
        path,
        commentIds: [id(index + 1)],
      });
    }

    const move = { taskId: COMMENT_TASK_ID, from: kept, to: PATH };
    await comments.moveDocument(move);
    await comments.moveDocument(move);

    await expect(comments.openThreadCounts(null)).resolves.toEqual(
      new Map([
        [
          COMMENT_TASK_ID,
          new Map([
            [PATH, 1],
            ["notes.md", 1],
          ]),
        ],
        [OTHER_TASK_ID, new Map([[kept, 1]])],
      ]),
    );
    await expect(waiting()).resolves.toEqual([]);
  });

  it("lets a thread follow its document when the document is put aside with its run", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11)],
    });
    const to = ".verdikt/tasks/rate-limit/variants/_run@r1/plan.md";

    bed.events.publish(
      new DocumentsSetAsideEvent({
        taskId: COMMENT_TASK_ID,
        moves: [{ from: PATH, to }],
      }),
    );

    await vi.waitFor(async () => {
      await expect(comments.openThreadCounts(null)).resolves.toEqual(
        new Map([[COMMENT_TASK_ID, new Map([[to, 1]])]]),
      );
    });
  });

  it("sends a moved thread to the organisation once more, with its new path", async () => {
    const org = "0193f5a0-7c1e-7a00-8000-000000000001";
    const owner = "0190a3c2-7b1e-7c00-8000-0000000000e1";
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: org, owner });
    await createTaskOwnedBy(bed, { taskId: COMMENT_TASK_ID, orgId: org });
    await outbox("comment.save").open(org);
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11)],
    });
    const to = ".verdikt/tasks/rate-limit/variants/careful/plan.md";

    await comments.moveDocument({ taskId: COMMENT_TASK_ID, from: PATH, to });

    const [entry] = await outbox("commentThread.save").outboxPage(
      { orgId: org, owner },
      10,
    );
    expect(entry).toMatchObject({
      args: { id: id(10), path: to },
      revision: 2,
    });
  });

  it("takes the new path of my own thread moved on another device", async () => {
    const owner = "0190a3c2-7b1e-7c00-8000-0000000000e1";
    const orgId = "0193f5a0-7c1e-7a00-8000-000000000001";
    const pull = (path: string, updatedAt: string): Promise<unknown> =>
      comments.applyRemote({
        orgId,
        owner,
        reached: 0,
        cursor: 0,
        threads: [
          {
            ...pulledThread({ threadId: id(10), taskId: COMMENT_TASK_ID }),
            owner,
            path,
            updatedAt,
          },
        ],
        comments: [
          {
            seq: 11,
            row: {
              ...pulledComment({ commentId: id(11), threadId: id(10) }),
              owner,
            },
          },
        ],
        places: sharedTasks([COMMENT_TASK_ID]),
      });

    await pull(PATH, "2026-11-23T10:00:00.000Z");
    await pull("moved.md", "2026-11-23T11:00:00.000Z");

    const threads = await comments.threadsOf(COMMENT_TASK_ID);
    expect(threads.map(({ path }) => path)).toEqual(["moved.md"]);
  });

  it("counts the open threads, mine and theirs, by task and by path", async () => {
    const org = "0193f5a0-7c1e-7a00-8000-000000000001";
    await outbox("comment.save").open(org);
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: COMMENT_TASK_ID,
      path: PATH,
      commentIds: [id(11)],
    });
    await writeCommentThread(bed.commands, {
      threadId: id(20),
      taskId: COMMENT_TASK_ID,
      path: "notes.md",
      commentIds: [id(21)],
    });
    await writeCommentThread(bed.commands, {
      threadId: id(30),
      taskId: OTHER_TASK_ID,
      path: PATH,
      commentIds: [id(31)],
    });
    await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: id(30) }),
    );
    await comments.applyRemote({
      orgId: org,
      owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
      reached: 0,
      cursor: 0,
      threads: [pulledThread({ threadId: id(40), taskId: COMMENT_TASK_ID })],
      comments: [],
      places: sharedTasks([COMMENT_TASK_ID]),
    });

    await expect(comments.openThreadCounts(null)).resolves.toEqual(
      new Map([
        [
          COMMENT_TASK_ID,
          new Map([
            [PATH, 2],
            ["notes.md", 1],
          ]),
        ],
      ]),
    );
    await expect(comments.openThreadCounts([OTHER_TASK_ID])).resolves.toEqual(
      new Map(),
    );
    await expect(comments.openThreadCounts([])).resolves.toEqual(new Map());
    await expect(comments.taskOfThread(id(30))).resolves.toBe(OTHER_TASK_ID);
    await expect(comments.taskOfThread(id(40))).resolves.toBe(COMMENT_TASK_ID);
    await expect(comments.taskOfThread(id(99))).resolves.toBeNull();
  });

  describe("the threads of another member", () => {
    const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
    const ME = "0190a3c2-7b1e-7c00-8000-0000000000e1";

    async function theirThread(): Promise<void> {
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: ORG, owner: ME });
      await createTaskOwnedBy(bed, { taskId: COMMENT_TASK_ID, orgId: ORG });
      await outbox("comment.save").open(ORG);
      await comments.applyRemote({
        orgId: ORG,
        owner: ME,
        reached: 0,
        cursor: 0,
        threads: [pulledThread({ threadId: id(10), taskId: COMMENT_TASK_ID })],
        comments: [
          {
            seq: 11,
            row: pulledComment({ commentId: id(11), threadId: id(10) }),
          },
        ],
        places: sharedTasks([COMMENT_TASK_ID]),
      });
    }

    it("queues the resolution of their thread apart from the outbox of my own writes, one revision per change", async () => {
      await theirThread();

      await bed.commands.execute(
        new ResolveCommentThreadCommand({ threadId: id(10) }),
      );
      await bed.commands.execute(
        new ReopenCommentThreadCommand({ threadId: id(10) }),
      );

      await expect(waiting()).resolves.toEqual([]);
      const [entry] = await outbox("commentThread.resolve").outboxPage(
        { orgId: ORG, owner: ME },
        10,
      );
      expect(entry).toMatchObject({
        args: { id: id(10), resolvedAt: null },
        revision: 2,
      });
    });

    it("forgets a resolution the server acknowledged at its revision, or refused", async () => {
      await theirThread();
      await bed.commands.execute(
        new ResolveCommentThreadCommand({ threadId: id(10) }),
      );

      await outbox("commentThread.resolve").acknowledge(
        { orgId: ORG, owner: ME },
        [],
      );
      await outbox("commentThread.resolve").acknowledge(
        { orgId: ORG, owner: ME },
        [{ id: id(10), revision: 2 }],
      );
      await expect(
        outbox("commentThread.resolve").outboxPage(
          { orgId: ORG, owner: ME },
          10,
        ),
      ).resolves.toHaveLength(1);
      await outbox("commentThread.resolve").drop({ orgId: ORG, owner: ME }, []);
      await outbox("commentThread.resolve").acknowledge(
        { orgId: ORG, owner: ME },
        [{ id: id(10), revision: 1 }],
      );
      await expect(
        outbox("commentThread.resolve").outboxPage(
          { orgId: ORG, owner: ME },
          10,
        ),
      ).resolves.toEqual([]);

      await bed.commands.execute(
        new ReopenCommentThreadCommand({ threadId: id(10) }),
      );
      await outbox("commentThread.resolve").drop({ orgId: ORG, owner: ME }, [
        id(10),
      ]);
      await expect(
        outbox("commentThread.resolve").outboxPage(
          { orgId: ORG, owner: ME },
          10,
        ),
      ).resolves.toEqual([]);
    });

    it("still queues the resolution of my own thread in the outbox of my writes", async () => {
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: ORG, owner: ME });
      await createTaskOwnedBy(bed, { taskId: COMMENT_TASK_ID, orgId: ORG });
      await outbox("comment.save").open(ORG);
      await writeCommentThread(bed.commands, {
        threadId: id(20),
        taskId: COMMENT_TASK_ID,
        path: PATH,
        commentIds: [id(21)],
      });

      await bed.commands.execute(
        new ResolveCommentThreadCommand({ threadId: id(20) }),
      );

      await expect(waiting()).resolves.toEqual([
        { kind: "thread", row_id: id(20) },
        { kind: "comment", row_id: id(21) },
      ]);
      await expect(
        outbox("commentThread.resolve").outboxPage(
          { orgId: ORG, owner: ME },
          10,
        ),
      ).resolves.toEqual([]);
    });

    it("forgets their threads with their task", async () => {
      await theirThread();

      await comments.forgetMemberTasks(new Set([COMMENT_TASK_ID]));

      await expect(comments.threadsOf(COMMENT_TASK_ID)).resolves.toEqual([]);
    });
  });

  describe("applyRemote", () => {
    it("asks the database as many times for a page of thirty threads as for a page of one", async () => {
      await outbox("comment.save").open("org");
      await comments.applyRemote(pageOf(30));

      const one = await queriesOn("comment", () =>
        comments.applyRemote(pageOf(1)),
      );
      const thirty = await queriesOn("comment", () =>
        comments.applyRemote(pageOf(30)),
      );

      expect(one.length).toBeGreaterThan(0);
      expect(thirty).toHaveLength(one.length);
      await expect(comments.threadsOf(COMMENT_TASK_ID)).resolves.toHaveLength(
        30,
      );
    });

    it("writes the threads of the tasks here with their comments, and skips the others and the rows it cannot read", async () => {
      await expect(
        comments.applyRemote({
          orgId: "org",
          owner: "someone",
          reached: 0,
          cursor: 0,
          threads: [
            pulledThread({ threadId: id(10), taskId: COMMENT_TASK_ID }),
            pulledThread({ threadId: id(20), taskId: OTHER_TASK_ID }),
            pulledThread({
              threadId: id(30),
              taskId: COMMENT_TASK_ID,
              exact: "",
            }),
          ],
          comments: [
            {
              seq: 11,
              row: pulledComment({ commentId: id(11), threadId: id(10) }),
            },
            {
              seq: 21,
              row: pulledComment({ commentId: id(21), threadId: id(20) }),
            },
            { seq: 12, row: { id: id(12) } },
          ],
          places: sharedTasks([COMMENT_TASK_ID]),
        }),
      ).resolves.toEqual(new Set([COMMENT_TASK_ID]));

      await expect(comments.count(BOTH_TASKS)).resolves.toBe(1);
    });

    it("adds a pulled comment to the thread this device already has, and leaves out one whose thread it does not have", async () => {
      const remote = {
        orgId: "org",
        owner: "someone",
        reached: 0,
        cursor: 0,
        threads: [pulledThread({ threadId: id(10), taskId: COMMENT_TASK_ID })],
        comments: [
          {
            seq: 11,
            row: pulledComment({ commentId: id(11), threadId: id(10) }),
          },
        ],
        places: sharedTasks([COMMENT_TASK_ID]),
      };
      await comments.applyRemote(remote);

      await comments.applyRemote({
        ...remote,
        threads: [],
        comments: [
          {
            seq: 12,
            row: pulledComment({ commentId: id(12), threadId: id(10) }),
          },
          {
            seq: 41,
            row: pulledComment({ commentId: id(41), threadId: id(40) }),
          },
        ],
      });

      await expect(comments.count(BOTH_TASKS)).resolves.toBe(2);
    });

    it("says which comments arrived on this device in the page, with the page's reached seq, and nothing again for a replayed page", async () => {
      await outbox("comment.save").open("org");
      const pulledPages: CommentsPulledEvent[] = [];
      bed.events.pipe(ofType(CommentsPulledEvent)).subscribe((event) => {
        pulledPages.push(event);
      });
      const page = {
        orgId: "org",
        owner: "me",
        reached: 40,
        cursor: 35,
        threads: [pulledThread({ threadId: id(10), taskId: COMMENT_TASK_ID })],
        comments: [
          {
            seq: 31,
            row: pulledComment({ commentId: id(11), threadId: id(10) }),
          },
        ],
        places: sharedTasks([COMMENT_TASK_ID]),
      };

      await comments.applyRemote(page);
      await comments.applyRemote(page);

      expect(pulledPages).toEqual([
        new CommentsPulledEvent("org", {
          reached: 40,
          cursor: 35,
          arrivals: [
            {
              writtenWith: null,
              commentId: id(11),
              threadId: id(10),
              taskId: COMMENT_TASK_ID,
              path: PATH,
              author: "someone",
              body: "Written on the other Mac",
              isReply: false,
              iWroteInThread: false,
              documentMine: true,
              memberTask: false,
              seq: 31,
            },
          ],
        }),
        new CommentsPulledEvent("org", {
          reached: 40,
          cursor: 35,
          arrivals: [],
        }),
      ]);
    });

    it("says in the log each pulled row it skips because its task or its thread is not on this device", async () => {
      await comments.applyRemote({
        orgId: "org",
        owner: "someone",
        reached: 0,
        cursor: 0,
        threads: [pulledThread({ threadId: id(20), taskId: OTHER_TASK_ID })],
        comments: [
          {
            seq: 41,
            row: pulledComment({ commentId: id(41), threadId: id(40) }),
          },
        ],
        places: sharedTasks([COMMENT_TASK_ID]),
      });

      expect(bed.logger.messages("info")).toEqual(
        expect.arrayContaining([
          "a pulled comment thread's task is not on this device, it is skipped",
          "a pulled comment's thread is not on this device, it is skipped",
        ]),
      );
    });
  });
});

function pulledThread({
  threadId,
  taskId,
  exact = "the plan",
}: {
  threadId: string;
  taskId: string;
  exact?: string;
}): Record<string, unknown> {
  return {
    id: threadId,
    owner: "someone",
    visibility: "organization",
    createdAt: AT.toISOString(),
    updatedAt: AT.toISOString(),
    deletedAt: null,
    taskId,
    path: PATH,
    anchor: { unit: "block", exact, prefix: null, suffix: null },
    resolvedAt: null,
    resolvedBy: null,
  };
}

function pulledComment({
  commentId,
  threadId,
}: {
  commentId: string;
  threadId: string;
}): Record<string, unknown> {
  return {
    id: commentId,
    owner: "someone",
    visibility: "organization",
    createdAt: AT.toISOString(),
    updatedAt: AT.toISOString(),
    deletedAt: null,
    threadId,
    body: "Written on the other Mac",
    editedAt: null,
  };
}

function pageOf(size: number): RemoteCommentRows {
  const indexes = Array.from({ length: size }, (_, index) => index);
  return {
    orgId: "org",
    owner: "someone",
    reached: 0,
    cursor: 0,
    threads: indexes.map((index) =>
      pulledThread({ threadId: id(100 + index), taskId: COMMENT_TASK_ID }),
    ),
    comments: indexes.map((index) => ({
      seq: index + 1,
      row: pulledComment({
        commentId: id(200 + index),
        threadId: id(100 + index),
      }),
    })),
    places: sharedTasks([COMMENT_TASK_ID]),
  };
}
