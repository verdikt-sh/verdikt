import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { EditCommentCommand } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import {
  CommentNotTheAuthorException,
  CommentThreadNotFoundException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import {
  bootComments,
  COMMENT_TASK_ID,
  handCommentTo,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const FIRST_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000000b3";
const OPENED = new Date("2026-11-14T10:00:00.000Z");
const EDITED = new Date("2026-11-14T12:00:00.000Z");

describe("EditCommentCommandHandler", () => {
  let bed: TaskCreationBed;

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
    await bed.commands.execute(
      new ReplyToCommentThreadCommand({
        writtenWith: null,
        threadId: THREAD_ID,
        id: REPLY_ID,
        body: "Because.",
      }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("replaces the body of my comment, marks it edited and writes only its row", async () => {
    bed.clock.set(EDITED);

    const edited = await bed.commands.execute(
      new EditCommentCommand({
        writtenWith: null,
        threadId: THREAD_ID,
        commentId: FIRST_ID,
        body: "Why this week?",
      }),
    );

    expect(
      edited.comments.map((comment) => [
        comment.id,
        comment.body,
        comment.createdAt,
        comment.editedAt,
      ]),
    ).toEqual([
      [FIRST_ID, "Why this week?", OPENED, EDITED],
      [REPLY_ID, "Because.", OPENED, null],
    ]);
    const { threads } = await bed.queries.execute(
      new ListCommentThreadsQuery({
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
      }),
    );
    expect(threads).toEqual([edited]);
    const db = bed.module.get<symbol, CommentDb>(COMMENT_DB);
    const rows = [
      ...(await db
        .selectFrom("comment_thread")
        .select(["id", "updated_at"])
        .execute()),
      ...(await db
        .selectFrom("comment")
        .select(["id", "updated_at"])
        .orderBy("id")
        .execute()),
    ];
    expect(rows).toEqual([
      { id: THREAD_ID, updated_at: OPENED },
      { id: FIRST_ID, updated_at: EDITED },
      { id: REPLY_ID, updated_at: OPENED },
    ]);
  });

  it("refuses to edit a comment someone else wrote", async () => {
    await handCommentTo(bed.module, {
      id: FIRST_ID,
      owner: "0190a3c2-7b1e-7c00-8000-0000000000a9",
    });

    await expect(
      bed.commands.execute(
        new EditCommentCommand({
          writtenWith: null,
          threadId: THREAD_ID,
          commentId: FIRST_ID,
          body: "Mine now",
        }),
      ),
    ).rejects.toThrow(CommentNotTheAuthorException);
  });

  it("refuses to edit a comment of a thread that is not here", async () => {
    await expect(
      bed.commands.execute(
        new EditCommentCommand({
          writtenWith: null,
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          commentId: FIRST_ID,
          body: "Hello?",
        }),
      ),
    ).rejects.toThrow(CommentThreadNotFoundException);
  });
});
