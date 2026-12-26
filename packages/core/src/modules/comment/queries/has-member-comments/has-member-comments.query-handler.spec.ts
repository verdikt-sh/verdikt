import { CommentService } from "@repo/core/modules/comment/comment.service";
import { HasMemberCommentsQuery } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.query";
import {
  bootComments,
  COMMENT_TASK_ID,
  createTaskOwnedBy,
  deleteComment,
  pullTheirComments,
  replyInThread,
  sharedTasks,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c2";
const MY_THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";
const MY_COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000d2";
const THEIR_THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000e1";
const THEIR_COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000e2";
const MY_REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000000e3";
const AT = "2026-11-24T10:00:00.000Z";

describe("HasMemberCommentsQueryHandler", () => {
  let bed: TaskCreationBed;
  let me: { orgId: string; owner: string };

  beforeEach(async () => {
    bed = await bootComments();
    const [task] = await createTaskOwnedBy(bed, COMMENT_TASK_ID);
    me = { orgId: task?.org_id ?? "", owner: task?.owner ?? "" };
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function answer(taskId = COMMENT_TASK_ID): Promise<unknown> {
    return bed.queries.execute(new HasMemberCommentsQuery({ taskId }));
  }

  function pullTheirThread(deletedAt: string | null): Promise<void> {
    return pullTheirComments(bed.module, {
      ...me,
      threads: [{ threadId: THEIR_THREAD_ID, taskId: COMMENT_TASK_ID }],
      comments: [
        { id: THEIR_COMMENT_ID, threadId: THEIR_THREAD_ID, deletedAt },
      ],
    });
  }

  function writeMyThread(): Promise<void> {
    return writeCommentThread(bed.commands, {
      threadId: MY_THREAD_ID,
      taskId: COMMENT_TASK_ID,
      path: "plan.md",
      commentIds: [MY_COMMENT_ID],
    });
  }

  async function pullTheirReplyToMine(deletedAt: string | null): Promise<void> {
    await pullTheirComments(bed.module, { ...me, threads: [], comments: [] });
    await bed.module.get(CommentService).applyRemote({
      ...me,
      reached: 0,
      cursor: 0,
      threads: [],
      comments: [
        {
          seq: 1,
          row: {
            id: THEIR_COMMENT_ID,
            owner: "someone",
            visibility: "organization",
            createdAt: AT,
            updatedAt: AT,
            deletedAt,
            threadId: MY_THREAD_ID,
            body: "By key.",
            editedAt: null,
          },
        },
      ],
      places: sharedTasks([COMMENT_TASK_ID]),
    });
  }

  it("says no while only my comments are on the task", async () => {
    await writeMyThread();

    await expect(answer()).resolves.toEqual({ memberComments: false });
  });

  it("says yes once another member opened a thread on the task, and on that task alone", async () => {
    await pullTheirThread(null);

    await expect(answer()).resolves.toEqual({ memberComments: true });
    await expect(answer(OTHER_TASK_ID)).resolves.toEqual({
      memberComments: false,
    });
  });

  it.each([
    { reply: "there", deletedAt: null, memberComments: true },
    { reply: "deleted", deletedAt: AT, memberComments: false },
  ])(
    "answers $memberComments when their reply in my thread is $reply",
    async ({ deletedAt, memberComments }) => {
      await writeMyThread();
      await pullTheirReplyToMine(deletedAt);

      await expect(answer()).resolves.toEqual({ memberComments });
    },
  );

  it("still says yes when only my reply is left in their thread, since it leaves with it, and no once it is deleted too", async () => {
    await pullTheirThread(null);
    await replyInThread(bed.commands, {
      threadId: THEIR_THREAD_ID,
      commentId: MY_REPLY_ID,
    });
    await pullTheirThread(AT);
    await expect(answer()).resolves.toEqual({ memberComments: true });

    await deleteComment(bed.commands, {
      threadId: THEIR_THREAD_ID,
      commentId: MY_REPLY_ID,
    });

    await expect(answer()).resolves.toEqual({ memberComments: false });
  });
});
