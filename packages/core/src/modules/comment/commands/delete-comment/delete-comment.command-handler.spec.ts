import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { DeleteCommentCommand } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import {
  CommentNotFoundException,
  CommentThreadNotFoundException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import {
  bootComments,
  COMMENT_TASK_ID,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const FIRST_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000000b3";
const OPENED = new Date("2026-11-14T10:00:00.000Z");
const DELETED = new Date("2026-11-14T12:00:00.000Z");

describe("DeleteCommentCommandHandler", () => {
  let bed: TaskCreationBed;

  function listed(): Promise<unknown[]> {
    return bed.queries
      .execute(
        new ListCommentThreadsQuery({
          taskId: COMMENT_TASK_ID,
          path: "docs/plan.md",
        }),
      )
      .then(({ threads }) => threads);
  }

  function updates(): Promise<unknown[]> {
    const db = bed.module.get<symbol, CommentDb>(COMMENT_DB);
    return Promise.all([
      db
        .selectFrom("comment_thread")
        .select(["id", "updated_at", "deleted_at"])
        .execute(),
      db
        .selectFrom("comment")
        .select(["id", "updated_at", "deleted_at", "body"])
        .orderBy("id")
        .execute(),
    ]).then((tables) => tables.flat());
  }

  beforeEach(async () => {
    bed = await bootComments();
    bed.clock.set(OPENED);
    await bed.commands.execute(
      new CreateCommentThreadCommand({
        writtenWith: null,
        id: THREAD_ID,
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
        anchor: {
          unit: "block",
          exact: "the plan",
          prefix: null,
          suffix: null,
        },
        comment: { id: FIRST_ID, body: "Why now?" },
      }),
    );
    bed.clock.set(DELETED);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("deletes the thread with its only comment, in the same write", async () => {
    const deleted = await bed.commands.execute(
      new DeleteCommentCommand({ threadId: THREAD_ID, commentId: FIRST_ID }),
    );

    expect(deleted).toEqual({ thread: null });
    await expect(listed()).resolves.toEqual([]);
    await expect(updates()).resolves.toEqual([
      { id: THREAD_ID, updated_at: DELETED, deleted_at: DELETED },
      { id: FIRST_ID, updated_at: DELETED, deleted_at: DELETED, body: "" },
    ]);
  });

  it("keeps a deleted comment emptied while a reply follows it, and leaves the thread row alone", async () => {
    await bed.commands.execute(
      new ReplyToCommentThreadCommand({
        writtenWith: null,
        threadId: THREAD_ID,
        id: REPLY_ID,
        body: "Because.",
      }),
    );

    const deleted = await bed.commands.execute(
      new DeleteCommentCommand({ threadId: THREAD_ID, commentId: FIRST_ID }),
    );

    expect(
      deleted.thread?.comments.map((comment) => [
        comment.id,
        comment.body,
        comment.deleted,
      ]),
    ).toEqual([
      [FIRST_ID, "", true],
      [REPLY_ID, "Because.", false],
    ]);
    await expect(listed()).resolves.toEqual([deleted.thread]);
    await expect(updates()).resolves.toEqual([
      { id: THREAD_ID, updated_at: OPENED, deleted_at: null },
      { id: FIRST_ID, updated_at: DELETED, deleted_at: DELETED, body: "" },
      { id: REPLY_ID, updated_at: DELETED, deleted_at: null, body: "Because." },
    ]);
  });

  it("refuses to delete a comment twice, and a comment of a thread that is not here", async () => {
    await bed.commands.execute(
      new ReplyToCommentThreadCommand({
        writtenWith: null,
        threadId: THREAD_ID,
        id: REPLY_ID,
        body: "Because.",
      }),
    );
    await bed.commands.execute(
      new DeleteCommentCommand({ threadId: THREAD_ID, commentId: FIRST_ID }),
    );

    await expect(
      bed.commands.execute(
        new DeleteCommentCommand({ threadId: THREAD_ID, commentId: FIRST_ID }),
      ),
    ).rejects.toThrow(CommentNotFoundException);
    await expect(
      bed.commands.execute(
        new DeleteCommentCommand({
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          commentId: FIRST_ID,
        }),
      ),
    ).rejects.toThrow(CommentThreadNotFoundException);
  });
});
