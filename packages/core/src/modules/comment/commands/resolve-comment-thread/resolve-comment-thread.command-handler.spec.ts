import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadNotFoundException } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { GetCommentAuthorQuery } from "@repo/core/modules/comment/queries/get-comment-author/get-comment-author.query";
import {
  bootComments,
  COMMENT_TASK_ID,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const FIRST_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const OPENED = new Date("2026-11-14T10:00:00.000Z");
const RESOLVED = new Date("2026-11-14T12:00:00.000Z");
const AGAIN = new Date("2026-11-14T13:00:00.000Z");

describe("ResolveCommentThreadCommandHandler", () => {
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
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("resolves the thread for the current author, and a second resolve changes nothing", async () => {
    bed.clock.set(RESOLVED);
    const resolved = await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: THREAD_ID }),
    );
    bed.clock.set(AGAIN);
    const again = await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: THREAD_ID }),
    );

    const author = await bed.queries.execute(new GetCommentAuthorQuery());

    expect(resolved.resolvedAt).toEqual(RESOLVED);
    expect(again).toEqual(resolved);
    const rows = await bed.module
      .get<symbol, CommentDb>(COMMENT_DB)
      .selectFrom("comment_thread")
      .select(["resolved_by", "resolved_at", "updated_at"])
      .execute();
    expect(rows).toEqual([
      { resolved_by: author.id, resolved_at: RESOLVED, updated_at: RESOLVED },
    ]);
  });

  it("refuses to resolve a thread that is not here", async () => {
    await expect(
      bed.commands.execute(
        new ResolveCommentThreadCommand({
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        }),
      ),
    ).rejects.toThrow(CommentThreadNotFoundException);
  });
});
