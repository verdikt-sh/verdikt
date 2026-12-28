import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { CommentThreadNotFoundException } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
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
const LATER = new Date("2026-11-14T12:00:00.000Z");

describe("ReplyToCommentThreadCommandHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments();
    await bed.commands.execute(
      new CreateCommentThreadCommand({
        writtenWith: null,
        id: THREAD_ID,
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
        anchor: { unit: "code", exact: "x = 1", prefix: null, suffix: null },
        comment: { id: FIRST_ID, body: "Why 1?" },
      }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("adds the reply after the first comment and gives back the whole thread", async () => {
    bed.clock.set(LATER);

    const replied = await bed.commands.execute(
      new ReplyToCommentThreadCommand({
        writtenWith: null,
        threadId: THREAD_ID,
        id: REPLY_ID,
        body: "It was 0 before.",
      }),
    );

    expect(
      replied.comments.map((comment) => [
        comment.id,
        comment.body,
        comment.createdAt,
      ]),
    ).toEqual([
      [FIRST_ID, "Why 1?", expect.any(Date)],
      [REPLY_ID, "It was 0 before.", LATER],
    ]);
    const { threads } = await bed.queries.execute(
      new ListCommentThreadsQuery({
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
      }),
    );
    expect(threads).toEqual([replied]);
  });

  it("refuses a reply to a thread that is not here", async () => {
    await expect(
      bed.commands.execute(
        new ReplyToCommentThreadCommand({
          writtenWith: null,
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          id: REPLY_ID,
          body: "Hello?",
        }),
      ),
    ).rejects.toThrow(CommentThreadNotFoundException);
  });
});
