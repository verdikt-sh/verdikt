import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  bootComments,
  COMMENT_TASK_ID,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";

function opening() {
  return new CreateCommentThreadCommand({
    writtenWith: null,
    id: THREAD_ID,
    taskId: COMMENT_TASK_ID,
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: "", suffix: null },
    comment: {
      id: "0190a3c2-7b1e-7c00-8000-0000000000b2",
      body: "Is this still true?",
    },
  });
}

function replying() {
  return new ReplyToCommentThreadCommand({
    writtenWith: null,
    id: "0190a3c2-7b1e-7c00-8000-0000000000b3",
    threadId: THREAD_ID,
    body: "It is.",
  });
}

describe("CommentOwnerService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  it.each([
    { written: "a thread", before: [], command: opening },
    { written: "a reply", before: [opening], command: replying },
  ])(
    "lets the next turn run while $written waits for the member names",
    async ({ before, command }) => {
      for (const make of before) {
        await bed.commands.execute(make());
      }
      const names = Promise.withResolvers<ReadonlyMap<string, string>>();
      const asked = vi
        .spyOn(bed.module.get(ServerService), "memberNames")
        .mockReturnValue(names.promise);
      const writing = bed.commands.execute(command());
      await vi.waitFor(() => {
        expect(asked).toHaveBeenCalled();
      });
      const nextTurn = vi.fn(() => Promise.resolve());

      const next = bed.module.get(CommentOwnerService).write(nextTurn);

      try {
        await vi.waitFor(() => {
          expect(nextTurn).toHaveBeenCalled();
        });
      } finally {
        names.resolve(new Map());
        await Promise.all([writing, next]);
      }
    },
  );
});
