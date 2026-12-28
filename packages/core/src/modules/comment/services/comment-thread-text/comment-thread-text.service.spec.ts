import { CommentService } from "@repo/core/modules/comment/comment.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  deleteComment,
  pullTheirThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MINE = "0190a3c2-7b1e-7c00-8000-000000010001";
const THEIRS = "0190a3c2-7b1e-7c00-8000-000000010002";
const FIRST = "0190a3c2-7b1e-7c00-8000-000000020001";
const SECOND = "0190a3c2-7b1e-7c00-8000-000000020002";

describe("CommentThreadTextService", () => {
  let bed: TaskCreationBed;
  let comments: CommentService;

  beforeEach(async () => {
    bed = await bootComments();
    comments = bed.module.get(CommentService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("gives the passage and the comments left in my threads and in those of others", async () => {
    await writeCommentThread(bed.commands, {
      threadId: MINE,
      taskId: COMMENT_TASK_ID,
      path: "plan.md",
      commentIds: [FIRST, SECOND],
    });
    await deleteComment(bed.commands, {
      threadId: MINE,
      commentId: FIRST,
    });
    await pullTheirThread(bed.module, {
      orgId: "org-1",
      owner: "alex",
      threadId: THEIRS,
      taskId: COMMENT_TASK_ID,
    });

    const texts = await comments.threadTexts([MINE, THEIRS]);

    expect(texts.get(MINE)?.bodies).toHaveLength(1);
    expect(texts.get(THEIRS)).toEqual({
      taskId: COMMENT_TASK_ID,
      path: "plan.md",
      passage: "the plan",
      bodies: [],
    });
    await expect(comments.threadTexts([])).resolves.toEqual(new Map());
  });
});
