import { MarkCommentThreadReadCommand } from "@repo/core/modules/comment/commands/mark-comment-thread-read/mark-comment-thread-read.command";
import { MarkCommentUnreadCommand } from "@repo/core/modules/comment/commands/mark-comment-unread/mark-comment-unread.command";
import { ListUnreadCommentsQuery } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.query";
import {
  bootComments,
  createTaskOwnedBy,
  pullTheirComments,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MY_TASK = "0190a3c2-7b1e-7c00-8000-0000000000c1";

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "MarkCommentUnreadCommandHandler",
  () => {
    let bed: TaskCreationBed;

    beforeEach(async () => {
      bed = await bootComments();
      const [task] = await createTaskOwnedBy(bed, MY_TASK);
      await writeCommentThread(bed.commands, {
        threadId: id(10),
        taskId: MY_TASK,
        path: "plan.md",
        commentIds: [id(11)],
      });
      await pullTheirComments(bed.module, {
        orgId: task?.org_id ?? "",
        owner: task?.owner ?? "",
        threads: [{ threadId: id(20), taskId: MY_TASK, path: "notes.md" }],
        comments: [
          { id: id(12), threadId: id(10) },
          { id: id(13), threadId: id(10) },
          { id: id(14), threadId: id(10) },
          { id: id(21), threadId: id(20) },
        ],
      });
    });

    afterEach(async () => {
      await bed.module.close();
    });

    async function unread(): Promise<Record<string, number>> {
      const { threads } = await bed.queries.execute(
        new ListUnreadCommentsQuery(),
      );
      return Object.fromEntries(
        threads.map((thread) => [thread.threadId, thread.unread]),
      );
    }

    it("makes a read thread unread again from the comment picked on", async () => {
      await bed.commands.execute(
        new MarkCommentThreadReadCommand({ threadId: id(10), upTo: id(14) }),
      );

      await bed.commands.execute(
        new MarkCommentUnreadCommand({ threadId: id(10), commentId: id(13) }),
      );

      await expect(unread()).resolves.toEqual({ [id(10)]: 2, [id(20)]: 1 });
    });

    it("makes every comment of a thread unread from its first one", async () => {
      await bed.commands.execute(
        new MarkCommentThreadReadCommand({ threadId: id(20), upTo: id(21) }),
      );

      await bed.commands.execute(
        new MarkCommentUnreadCommand({ threadId: id(20), commentId: id(21) }),
      );

      await expect(unread()).resolves.toEqual({ [id(10)]: 3, [id(20)]: 1 });
    });

    it("leaves the thread read when the comment picked is my own", async () => {
      await bed.commands.execute(
        new MarkCommentThreadReadCommand({ threadId: id(10), upTo: id(14) }),
      );

      await bed.commands.execute(
        new MarkCommentUnreadCommand({ threadId: id(10), commentId: id(11) }),
      );

      await expect(unread()).resolves.toEqual({ [id(20)]: 1 });
    });
  },
);
