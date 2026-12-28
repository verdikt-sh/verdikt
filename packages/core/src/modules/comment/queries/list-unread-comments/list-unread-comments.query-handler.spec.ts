import { ReplyToCommentThreadCommand } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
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
const THEIR_TASK = "0190a3c2-7b1e-7c00-8000-0000000000c2";

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "ListUnreadCommentsQueryHandler",
  () => {
    let bed: TaskCreationBed;
    let me: { orgId: string; owner: string };

    beforeEach(async () => {
      bed = await bootComments();
      const [task] = await createTaskOwnedBy(bed, MY_TASK);
      me = { orgId: task?.org_id ?? "", owner: task?.owner ?? "" };
    });

    afterEach(async () => {
      await bed.module.close();
    });

    function unread(): Promise<unknown> {
      return bed.queries.execute(new ListUnreadCommentsQuery());
    }

    it("lists nothing before anyone else comments", async () => {
      await writeCommentThread(bed.commands, {
        threadId: id(10),
        taskId: MY_TASK,
        path: "plan.md",
        commentIds: [id(11), id(12)],
      });

      await expect(unread()).resolves.toEqual({ threads: [] });
    });

    it("lists the comments others wrote on the threads of my tasks, and never mine", async () => {
      await writeCommentThread(bed.commands, {
        threadId: id(10),
        taskId: MY_TASK,
        path: "plan.md",
        commentIds: [id(11)],
      });
      await pullTheirComments(bed.module, {
        ...me,
        threads: [{ threadId: id(20), taskId: MY_TASK, path: "notes.md" }],
        comments: [
          { id: id(12), threadId: id(10) },
          { id: id(21), threadId: id(20) },
          { id: id(22), threadId: id(20) },
        ],
      });

      await expect(unread()).resolves.toEqual({
        threads: [
          {
            threadId: id(10),
            taskId: MY_TASK,
            path: "plan.md",
            unread: 1,
            firstUnreadId: id(12),
          },
          {
            threadId: id(20),
            taskId: MY_TASK,
            path: "notes.md",
            unread: 2,
            firstUnreadId: id(21),
          },
        ],
      });
    });

    it("follows a thread on another member's task only once I wrote in it", async () => {
      await pullTheirComments(bed.module, {
        ...me,
        threads: [{ threadId: id(30), taskId: THEIR_TASK }],
        comments: [{ id: id(31), threadId: id(30) }],
      });
      const before = await unread();

      await bed.commands.execute(
        new ReplyToCommentThreadCommand({
          writtenWith: null,
          threadId: id(30),
          id: id(32),
          body: "Agreed.",
        }),
      );
      await pullTheirComments(bed.module, {
        ...me,
        threads: [],
        comments: [{ id: id(33), threadId: id(30) }],
      });

      expect(before).toEqual({ threads: [] });
      await expect(unread()).resolves.toEqual({
        threads: [
          {
            threadId: id(30),
            taskId: THEIR_TASK,
            path: "plan.md",
            unread: 2,
            firstUnreadId: id(31),
          },
        ],
      });
    });

    it("leaves out a deleted comment", async () => {
      await pullTheirComments(bed.module, {
        ...me,
        threads: [{ threadId: id(20), taskId: MY_TASK }],
        comments: [
          {
            id: id(21),
            threadId: id(20),
            deletedAt: new Date().toISOString(),
          },
        ],
      });

      await expect(unread()).resolves.toEqual({ threads: [] });
    });

    it("leaves out a resolved thread, mine or theirs", async () => {
      await writeCommentThread(bed.commands, {
        threadId: id(10),
        taskId: MY_TASK,
        path: "plan.md",
        commentIds: [id(11)],
      });
      await pullTheirComments(bed.module, {
        ...me,
        threads: [{ threadId: id(20), taskId: MY_TASK }],
        comments: [
          { id: id(12), threadId: id(10) },
          { id: id(21), threadId: id(20) },
        ],
      });

      for (const threadId of [id(10), id(20)]) {
        await bed.commands.execute(
          new ResolveCommentThreadCommand({ threadId }),
        );
      }

      await expect(unread()).resolves.toEqual({ threads: [] });
    });
  },
);
