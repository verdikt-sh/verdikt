import { syncOutboxNamed } from "@repo/core/libs/sync/sync-outbox";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CountOpenCommentThreadsQuery } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.query";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import { CommentCountService } from "@repo/core/modules/comment/services/comment-count/comment-count.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  createTaskOwnedBy,
  deleteComment,
  pullTheirComments,
  sharedTasks,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { CompiledQuery, type PluginTransformQueryArgs } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PATH = "plan.md";
const DELETED = "2026-11-24T10:00:00.000Z";

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

const THEIR_REPLY = {
  id: id(12),
  owner: "someone",
  visibility: "organization",
  createdAt: DELETED,
  updatedAt: DELETED,
  threadId: id(10),
  body: "Not any more.",
  editedAt: null,
};

describe.runIf(testDatabaseKind() === "sqlite")(
  "CommentCountService, on a thread whose authors each deleted their own comments",
  () => {
    let bed: TaskCreationBed;
    let comments: CommentService;
    let me: { orgId: string; owner: string };

    beforeEach(async () => {
      bed = await bootComments();
      comments = bed.module.get(CommentService);
      const [task] = await createTaskOwnedBy(bed, COMMENT_TASK_ID);
      me = { orgId: task?.org_id ?? "", owner: task?.owner ?? "" };
    });

    afterEach(async () => {
      await bed.module.close();
    });

    async function shown(): Promise<unknown> {
      const { threads } = await bed.queries.execute(
        new ListCommentThreadsQuery({ taskId: COMMENT_TASK_ID, path: PATH }),
      );
      const { counts } = await bed.queries.execute(
        new CountOpenCommentThreadsQuery({ taskId: COMMENT_TASK_ID }),
      );
      const open = await comments.openThreadCounts([COMMENT_TASK_ID]);
      return {
        threads: threads.map((thread) => ({
          id: thread.id,
          comments: thread.comments.map((comment) => comment.id),
        })),
        counted: counts.map((count) => count.open),
        onTheBoard: open.get(COMMENT_TASK_ID)?.get(PATH) ?? 0,
      };
    }

    const NOTHING = { threads: [], counted: [], onTheBoard: 0 };

    function theirThread(deletedAt: string | null = null): Promise<void> {
      return pullTheirComments(bed.module, {
        ...me,
        threads: [{ threadId: id(10), taskId: COMMENT_TASK_ID, path: PATH }],
        comments: [{ id: id(11), threadId: id(10), deletedAt }],
      });
    }

    function replyToTheirs(): Promise<unknown> {
      return bed.commands.execute(
        new ReplyToCommentThreadCommand({
          writtenWith: null,
          threadId: id(10),
          id: id(12),
          body: "Done.",
        }),
      );
    }

    it("measures the rows of members' threads and comments, by task", async () => {
      await expect(comments.memberSizes()).resolves.toEqual([]);

      await theirThread();

      await expect(comments.memberSizes()).resolves.toEqual([
        {
          orgId: me.orgId,
          taskId: COMMENT_TASK_ID,
          bytes: expect.any(Number),
          rows: 2,
        },
      ]);
    });

    it("shows my thread no more once its last comment, their reply, is deleted after mine", async () => {
      await writeCommentThread(bed.commands, {
        threadId: id(10),
        taskId: COMMENT_TASK_ID,
        path: PATH,
        commentIds: [id(11)],
      });
      await syncOutboxNamed(comments.syncOutboxes(), "comment.save").open(
        me.orgId,
      );
      const theirReply = (deletedAt: string | null): Promise<unknown> =>
        comments.applyRemote({
          ...me,
          reached: 12,
          cursor: 12,
          threads: [],
          comments: [{ seq: 12, row: { ...THEIR_REPLY, deletedAt } }],
          places: sharedTasks([COMMENT_TASK_ID]),
        });
      await theirReply(null);
      await deleteComment(bed.commands, {
        threadId: id(10),
        commentId: id(11),
      });
      await expect(shown()).resolves.toEqual({
        threads: [{ id: id(10), comments: [id(11), id(12)] }],
        counted: [1],
        onTheBoard: 1,
      });

      await theirReply(DELETED);

      await expect(shown()).resolves.toEqual(NOTHING);
    });

    it("shows their thread no more once I delete its last comment, and resolves nothing on the server", async () => {
      await theirThread();
      await replyToTheirs();
      await theirThread(DELETED);
      await expect(shown()).resolves.toMatchObject({
        threads: [{ id: id(10), comments: [id(11), id(12)] }],
        onTheBoard: 1,
      });

      await deleteComment(bed.commands, {
        threadId: id(10),
        commentId: id(12),
      });

      await expect(shown()).resolves.toEqual(NOTHING);
      await expect(
        syncOutboxNamed(
          comments.syncOutboxes(),
          "commentThread.resolve",
        ).outboxPage(me, 10),
      ).resolves.toEqual([]);
    });

    it("shows the thread again once someone answers in it", async () => {
      await theirThread(DELETED);
      await expect(shown()).resolves.toEqual(NOTHING);

      await pullTheirComments(bed.module, {
        ...me,
        threads: [],
        comments: [{ id: id(13), threadId: id(10) }],
      });

      await expect(shown()).resolves.toEqual({
        threads: [{ id: id(10), comments: [id(11), id(13)] }],
        counted: [1],
        onTheBoard: 1,
      });
    });

    it("finds the comments of a task's threads through their indexes, and reads no whole table", async () => {
      const db = bed.module.get<symbol, CommentDb>(COMMENT_DB);
      const built = new Map<unknown, PluginTransformQueryArgs>();
      const run: (PluginTransformQueryArgs | undefined)[] = [];
      const recording = db.withPlugin({
        transformQuery: (query) => {
          built.set(query.queryId, query);
          return query.node;
        },
        transformResult: ({ queryId, result }) => {
          run.push(built.get(queryId));
          return Promise.resolve(result);
        },
      });

      await new CommentCountService(recording).openThreadCounts([
        COMMENT_TASK_ID,
      ]);

      const steps: string[] = [];
      for (const query of run) {
        if (query === undefined) continue;
        const compiled = db
          .getExecutor()
          .compileQuery(query.node, query.queryId);
        const plan = await db.executeQuery<{ detail: string }>(
          CompiledQuery.raw(`explain query plan ${compiled.sql}`, [
            ...compiled.parameters,
          ]),
        );
        steps.push(...plan.rows.map(({ detail }) => detail));
      }
      expect(run).toHaveLength(2);
      expect(steps).toContainEqual(
        expect.stringMatching(/^SEARCH comment USING .*thread_id=/u),
      );
      expect(steps).toContainEqual(
        expect.stringMatching(/^SEARCH member_comment USING .*thread_id=/u),
      );
      expect(steps.filter((step) => /^SCAN \w*comment\w*/u.test(step))).toEqual(
        [],
      );
    });
  },
);
