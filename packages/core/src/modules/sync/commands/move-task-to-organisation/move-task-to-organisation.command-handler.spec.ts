import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import { ACTIVITY_THROTTLE_MS } from "@repo/core/modules/task-activity/task-activity.service";
import {
  OrganisationNotConnectedException,
  TaskNotPersonalException,
} from "@repo/core/modules/task/domain/task/task.exceptions";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  replyInThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import { recordConversation } from "@repo/core/test-utils/flow-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  organisationTables,
  pullPage,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-000000000002";
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0010";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000c0011";

describe("MoveTaskToOrganisationCommandHandler", () => {
  let bed: OrganisationBed;

  beforeEach(async () => {
    bed = await bootOrganisations();
  });

  afterEach(async () => {
    await bed.close();
  });

  function move(index: number, orgId: string): Promise<void> {
    return bed.commands.execute(
      new MoveTaskToOrganisationCommand({
        taskId: documentTaskId(index),
        orgId,
      }),
    );
  }

  function ownerOf(index: number): Promise<unknown> {
    return bed.module.get(TaskService).ownerOf(documentTaskId(index));
  }

  it("moves a Personal task into the organisation under the same id, and sends it there only", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const member = await bed.connect();

    await move(1, NORTHWIND_ID);

    await expect(ownerOf(1)).resolves.toEqual(member);
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toEqual([documentTaskId(1)]);
    });
    expect(bed.pushed.every(({ orgId }) => orgId === NORTHWIND_ID)).toBe(true);
    const elsewhere = await organisationTables(bed)
      .tasks.selectFrom("task_outbox")
      .select("org_id")
      .where("org_id", "!=", NORTHWIND_ID)
      .execute();
    expect(elsewhere).toEqual([]);
  });

  it.each(["flow", "tool"] as const)(
    "refuses a %s conversation, which stays in Personal",
    async (kind) => {
      await bed.createTask({ index: 1, title: "Change the ship flow" });
      await recordConversation(bed.module, { taskId: documentTaskId(1), kind });
      await bed.connect();
      const before = await ownerOf(1);

      await expect(move(1, NORTHWIND_ID)).rejects.toThrow(
        ArgumentInvalidException,
      );

      await expect(ownerOf(1)).resolves.toEqual(before);
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toEqual([]);
    },
  );

  it("finds a colleague's thread pulled while the task was Personal, and sends the reply written meanwhile", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();
    const at = "2026-11-14T10:00:00.000Z";
    await pullPage(bed, [
      {
        table: "comment_thread",
        row: {
          id: THREAD_ID,
          owner: "their-member",
          visibility: "organization",
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
          taskId: documentTaskId(1),
          path: "plan.md",
          anchor: { unit: "block", exact: "t", prefix: null, suffix: null },
          resolvedAt: null,
          resolvedBy: null,
        },
      },
    ]);
    await replyInThread(bed.commands, {
      threadId: THREAD_ID,
      commentId: COMMENT_ID,
    });
    expect(
      pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "comment.save" }),
    ).toEqual([]);

    await move(1, NORTHWIND_ID);

    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "comment.save" }),
      ).toEqual([COMMENT_ID]);
    });
  });

  it("takes the task's comments and documents with it", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [COMMENT_ID],
    });
    const member = await bed.connect();

    await move(1, NORTHWIND_ID);

    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, {
          orgId: NORTHWIND_ID,
          name: "commentThread.save",
        }),
      ).toEqual([THREAD_ID]);
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "comment.save" }),
      ).toEqual([COMMENT_ID]);
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "document.save" }),
      ).toHaveLength(1);
    });
    const { comments } = organisationTables(bed);
    await expect(
      comments
        .selectFrom("comment_thread")
        .select(["org_id", "owner"])
        .execute(),
    ).resolves.toEqual([{ org_id: member.orgId, owner: member.owner }]);
    await expect(
      comments.selectFrom("comment").select(["org_id", "owner"]).execute(),
    ).resolves.toEqual([{ org_id: member.orgId, owner: member.owner }]);
  });

  it("takes the task's images and PDFs a Personal task held back, once the organisation keeps them", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const folder = bed.taskFolderOf("fix-the-login");
    bed.disk.writeBytes({
      path: `${folder}/screen.png`,
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
      at: bed.clock.now(),
    });
    bed.disk.writeBytes({
      path: `${folder}/spec.pdf`,
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]),
      at: bed.clock.now(),
    });
    await bed.connect();

    await move(1, NORTHWIND_ID);

    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "document.save" }),
      ).toHaveLength(3);
    });
  });

  it("reports comments that could not follow, and makes them follow at the next start", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [COMMENT_ID],
    });
    const member = await bed.connect();
    vi.spyOn(
      bed.module.get(CommentService),
      "followTasks",
    ).mockRejectedValueOnce(new Error("the disk is full"));

    await expect(move(1, NORTHWIND_ID)).rejects.toThrow("the disk is full");
    await expect(ownerOf(1)).resolves.toEqual(member);

    await bed.module.get(SyncMoveService).resume();

    const { comments } = organisationTables(bed);
    await expect(
      comments
        .selectFrom("comment_thread")
        .select(["org_id", "owner"])
        .execute(),
    ).resolves.toEqual([{ org_id: member.orgId, owner: member.owner }]);
    await expect(
      comments.selectFrom("comment").select(["org_id", "owner"]).execute(),
    ).resolves.toEqual([{ org_id: member.orgId, owner: member.owner }]);
    await expect(
      comments
        .selectFrom("comment_outbox")
        .select(["org_id", "kind"])
        .orderBy("kind")
        .execute(),
    ).resolves.toEqual([
      { org_id: NORTHWIND_ID, kind: "comment" },
      { org_id: NORTHWIND_ID, kind: "thread" },
    ]);
  });

  it("refuses a task that already belongs to an organisation", async () => {
    const member = await bed.connect();
    await bed.createTask({ index: 1, title: "Fix the login" });

    await expect(move(1, NORTHWIND_ID)).rejects.toBeInstanceOf(
      TaskNotPersonalException,
    );
    await expect(ownerOf(1)).resolves.toEqual(member);
  });

  it("refuses an organisation that is not connected", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();

    await expect(move(1, CONTOSO_ID)).rejects.toBeInstanceOf(
      OrganisationNotConnectedException,
    );
    await expect(ownerOf(1)).resolves.toEqual(await bed.personal());
  });
});

describe("MoveTaskToOrganisationCommandHandler, once the server takes the activity of tasks", () => {
  let bed: OrganisationBed;

  beforeEach(async () => {
    bed = await bootOrganisations({ features: [TASK_ACTIVITY_FEATURE] });
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await bed.close();
  });

  it("sends the task's activity there", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();

    await bed.commands.execute(
      new MoveTaskToOrganisationCommand({
        taskId: documentTaskId(1),
        orgId: NORTHWIND_ID,
      }),
    );
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, {
          orgId: NORTHWIND_ID,
          name: "taskActivity.save",
        }),
      ).toEqual([documentTaskId(1)]);
    });
  });
});
