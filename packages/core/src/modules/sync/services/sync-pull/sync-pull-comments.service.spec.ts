import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { SyncChange } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import {
  replyInThread,
  resolveThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  organisationTables,
  pullPage,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0010";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000c0011";
const AT = "2026-11-14T10:00:00.000Z";
const LATER = "2027-11-14T10:00:00.000Z";
const GRACE = "grace";

type Row = Omit<SyncChange, "seq">;

interface PulledThread {
  owner: string;
  taskId: string;
  path?: string;
  updatedAt?: string;
  deletedAt?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

describe("SyncPullService, on my comments kept outside the organisation pulled", () => {
  let bed: OrganisationBed;

  beforeEach(async () => {
    bed = await bootOrganisations();
  });

  afterEach(async () => {
    await bed.close();
  });

  async function threadRows(): Promise<unknown> {
    const { comments } = organisationTables(bed);
    return {
      threads: await comments
        .selectFrom("comment_thread")
        .selectAll()
        .execute(),
      comments: await comments.selectFrom("comment").selectAll().execute(),
      copies: await comments
        .selectFrom("member_comment_thread")
        .selectAll()
        .execute(),
    };
  }

  it("keeps my reply in a member thread on a Personal task when its deletion is pulled", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const me = await bed.connect();
    await pullPage(bed, [
      threadRow({ owner: GRACE, taskId: documentTaskId(1) }),
    ]);
    await replyInThread(bed.commands, {
      threadId: THREAD_ID,
      commentId: COMMENT_ID,
    });
    const before = await threadRows();

    await pullPage(bed, [deletedComment(me.owner)]);

    await expect(threadRows()).resolves.toEqual(before);
  });

  it("keeps my thread on a Personal task as mine when only the deletion of its comment is pulled", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [COMMENT_ID],
    });
    const me = await bed.connect();
    const before = await threadRows();

    await pullPage(bed, [deletedComment(me.owner)]);

    await expect(threadRows()).resolves.toEqual(before);
    await resolveThread(bed.commands, THREAD_ID);
    await expect(threadRows()).resolves.toMatchObject({
      threads: [{ resolved_by: expect.any(String) }],
    });
  });

  it("keeps my thread and its comment while they have not followed their task to the organisation yet, then sends them", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [COMMENT_ID],
    });
    const me = await bed.connect();
    vi.spyOn(
      bed.module.get(CommentService),
      "followTasks",
    ).mockRejectedValueOnce(new Error("the disk is full"));
    await expect(
      bed.commands.execute(
        new MoveTaskToOrganisationCommand({
          taskId: documentTaskId(1),
          orgId: NORTHWIND_ID,
        }),
      ),
    ).rejects.toThrow("the disk is full");
    const before = await threadRows();

    await pullPage(bed, [
      threadRow({
        owner: me.owner,
        taskId: documentTaskId(1),
        path: "….md",
        updatedAt: LATER,
        deletedAt: LATER,
      }),
    ]);
    await pullPage(bed, [deletedComment(me.owner)]);

    await expect(threadRows()).resolves.toEqual(before);
    await bed.module.get(SyncMoveService).resume();
    await bed.engine.wake(null);
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "comment.save" }),
      ).toContain(COMMENT_ID);
    });
  });

  it("still applies another member's resolution of my thread on their task after a Disconnect and a new connection", async () => {
    const me = await bed.connect();
    await pullPage(bed, [theirTask()]);
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(7),
      path: "plan.md",
      commentIds: [COMMENT_ID],
    });
    await bed.commands.execute(
      new DisconnectCommand({ orgId: NORTHWIND_ID, leavesBehind: false }),
    );
    await bed.connect();

    await pullPage(bed, [
      theirTask(),
      threadRow({
        owner: me.owner,
        taskId: documentTaskId(7),
        updatedAt: LATER,
        resolvedAt: LATER,
        resolvedBy: GRACE,
      }),
    ]);

    await expect(threadRows()).resolves.toMatchObject({
      threads: [{ resolved_at: new Date(LATER), resolved_by: GRACE }],
    });
  });
});

function threadRow(change: PulledThread): Row {
  return {
    table: "comment_thread",
    row: {
      id: THREAD_ID,
      visibility: "organization",
      createdAt: AT,
      updatedAt: AT,
      deletedAt: null,
      path: "plan.md",
      anchor: { unit: "block", exact: "…", prefix: null, suffix: null },
      resolvedAt: null,
      resolvedBy: null,
      ...change,
    },
  };
}

function deletedComment(owner: string): Row {
  return {
    table: "comment",
    row: {
      id: COMMENT_ID,
      owner,
      visibility: "organization",
      createdAt: AT,
      updatedAt: LATER,
      deletedAt: LATER,
      threadId: THREAD_ID,
      body: "",
      editedAt: null,
    },
  };
}

function theirTask(): Row {
  return {
    table: "task",
    row: {
      id: documentTaskId(7),
      owner: GRACE,
      visibility: "organization",
      createdAt: AT,
      updatedAt: AT,
      deletedAt: null,
      title: "Their task",
      repoName: "verdikt",
      branch: null,
      archivedAt: null,
    },
  };
}
