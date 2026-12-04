import { MarkCommentsReadCommand } from "@repo/core/modules/comment/commands/mark-comments-read/mark-comments-read.command";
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
  "MarkCommentsReadCommandHandler",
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

    it("reads every thread of one document", async () => {
      await bed.commands.execute(
        new MarkCommentsReadCommand({ taskId: MY_TASK, path: "plan.md" }),
      );

      await expect(unread()).resolves.toEqual({ [id(20)]: 1 });
    });

    it("reads every thread of a task", async () => {
      await bed.commands.execute(
        new MarkCommentsReadCommand({ taskId: MY_TASK, path: null }),
      );

      await expect(unread()).resolves.toEqual({});
    });
  },
);
