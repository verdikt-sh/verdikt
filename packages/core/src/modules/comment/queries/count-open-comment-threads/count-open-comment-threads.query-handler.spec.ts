import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { DeleteCommentCommand } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import { CountOpenCommentThreadsQuery } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.query";
import {
  bootComments,
  COMMENT_TASK_ID,
  pullTheirComments,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c2";

describe("CountOpenCommentThreadsQueryHandler", () => {
  let bed: TaskCreationBed;
  let next = 0;

  async function open(
    taskId: string,
    path: string,
  ): Promise<{ threadId: string; commentId: string }> {
    next += 2;
    const threadId = `0190a3c2-7b1e-7c00-8000-${String(next).padStart(12, "0")}`;
    const commentId = `0190a3c2-7b1e-7c00-8000-${String(next + 1).padStart(12, "0")}`;
    await bed.commands.execute(
      new CreateCommentThreadCommand({
        writtenWith: null,
        id: threadId,
        taskId,
        path,
        anchor: {
          unit: "block",
          exact: "the plan",
          prefix: null,
          suffix: null,
        },
        comment: { id: commentId, body: "Why now?" },
      }),
    );
    return { threadId, commentId };
  }

  beforeEach(async () => {
    bed = await bootComments();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("counts the open threads of each document of a task, and leaves out a document with none", async () => {
    await open(COMMENT_TASK_ID, "docs/plan.md");
    await open(COMMENT_TASK_ID, "docs/plan.md");
    await open(COMMENT_TASK_ID, "README.md");
    const resolved = await open(COMMENT_TASK_ID, "docs/plan.md");
    await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: resolved.threadId }),
    );
    const allResolved = await open(COMMENT_TASK_ID, "docs/done.md");
    await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: allResolved.threadId }),
    );
    const deleted = await open(COMMENT_TASK_ID, "docs/gone.md");
    await bed.commands.execute(new DeleteCommentCommand(deleted));
    await open(OTHER_TASK_ID, "docs/plan.md");

    const { counts } = await bed.queries.execute(
      new CountOpenCommentThreadsQuery({ taskId: COMMENT_TASK_ID }),
    );

    expect(counts).toEqual([
      { path: "README.md", open: 1 },
      { path: "docs/plan.md", open: 2 },
    ]);
  });

  it("counts the open threads another member opened on the document beside mine", async () => {
    await open(COMMENT_TASK_ID, "docs/plan.md");
    await pullTheirComments(bed.module, {
      orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
      owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
      threads: [
        {
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000f1",
          taskId: COMMENT_TASK_ID,
          path: "docs/plan.md",
        },
        {
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000f3",
          taskId: COMMENT_TASK_ID,
          path: "README.md",
        },
      ],
      comments: [
        {
          id: "0190a3c2-7b1e-7c00-8000-0000000000f2",
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000f1",
        },
      ],
    });

    const { counts } = await bed.queries.execute(
      new CountOpenCommentThreadsQuery({ taskId: COMMENT_TASK_ID }),
    );

    expect(counts).toEqual([
      { path: "README.md", open: 1 },
      { path: "docs/plan.md", open: 2 },
    ]);
  });

  it("counts nothing for a task without threads", async () => {
    await expect(
      bed.queries.execute(
        new CountOpenCommentThreadsQuery({ taskId: OTHER_TASK_ID }),
      ),
    ).resolves.toEqual({ counts: [] });
  });
});
