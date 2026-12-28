import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadNotFoundException } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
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
const REOPENED = new Date("2026-11-14T13:00:00.000Z");
const AGAIN = new Date("2026-11-14T14:00:00.000Z");

describe("ReopenCommentThreadCommandHandler", () => {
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
    bed.clock.set(RESOLVED);
    await bed.commands.execute(
      new ResolveCommentThreadCommand({ threadId: THREAD_ID }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("reopens a resolved thread, and a second reopen changes nothing", async () => {
    bed.clock.set(REOPENED);
    const reopened = await bed.commands.execute(
      new ReopenCommentThreadCommand({ threadId: THREAD_ID }),
    );
    bed.clock.set(AGAIN);
    const again = await bed.commands.execute(
      new ReopenCommentThreadCommand({ threadId: THREAD_ID }),
    );

    expect(reopened.resolvedAt).toBeNull();
    expect(again).toEqual(reopened);
    const rows = await bed.module
      .get<symbol, CommentDb>(COMMENT_DB)
      .selectFrom("comment_thread")
      .select(["resolved_by", "resolved_at", "updated_at"])
      .execute();
    expect(rows).toEqual([
      { resolved_by: null, resolved_at: null, updated_at: REOPENED },
    ]);
  });

  it("refuses to reopen a thread that is not here", async () => {
    await expect(
      bed.commands.execute(
        new ReopenCommentThreadCommand({
          threadId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        }),
      ),
    ).rejects.toThrow(CommentThreadNotFoundException);
  });
});
