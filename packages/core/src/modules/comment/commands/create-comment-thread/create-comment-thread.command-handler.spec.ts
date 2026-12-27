import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { CommentDocumentRefusedException } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  createTaskOwnedBy,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const ANCHOR = {
  unit: "block" as const,
  exact: "the plan",
  prefix: "Here is ",
  suffix: null,
};

function opening(path = "docs/plan.md", body = "Is this still true?") {
  return new CreateCommentThreadCommand({
    writtenWith: null,
    id: THREAD_ID,
    taskId: COMMENT_TASK_ID,
    path,
    anchor: ANCHOR,
    comment: { id: COMMENT_ID, body },
  });
}

describe("CreateCommentThreadCommandHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("opens a thread that the document's list then gives back, with the author's name", async () => {
    const created = await bed.commands.execute(opening());

    const { threads } = await bed.queries.execute(
      new ListCommentThreadsQuery({
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
      }),
    );
    const identity = await bed.module
      .get(PreferenceService)
      .get("localIdentity");
    expect(threads).toEqual([created]);
    expect(created).toEqual({
      id: THREAD_ID,
      taskId: COMMENT_TASK_ID,
      path: "docs/plan.md",
      anchor: ANCHOR,
      createdAt: bed.clock.now(),
      resolvedAt: null,
      comments: [
        {
          id: COMMENT_ID,
          author: { id: identity?.owner, name: "You" },
          body: "Is this still true?",
          writtenWith: null,
          createdAt: bed.clock.now(),
          editedAt: null,
          deleted: false,
        },
      ],
    });
  });

  it("gives back the thread it already opened when it is sent again", async () => {
    const created = await bed.commands.execute(opening());

    await expect(
      bed.commands.execute(opening("docs/plan.md", "Sent twice")),
    ).resolves.toEqual(created);
  });

  it("refuses a document that is not Markdown", async () => {
    await expect(
      bed.commands.execute(opening("docs/plan.html")),
    ).rejects.toThrow(CommentDocumentRefusedException);
  });

  it("mints the local identity for a comment written before any task, and writes the next task under it", async () => {
    await bed.commands.execute(opening());
    const identity = await bed.module
      .get(PreferenceService)
      .get("localIdentity");

    const rows = await createTaskOwnedBy(bed, COMMENT_TASK_ID);

    expect(identity).not.toBeNull();
    expect(rows).toEqual([{ org_id: identity?.orgId, owner: identity?.owner }]);
  });
});
