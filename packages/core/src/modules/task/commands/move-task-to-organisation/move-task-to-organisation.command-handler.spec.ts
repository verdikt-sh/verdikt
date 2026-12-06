import { MoveTaskToOrganisationCommand } from "@repo/core/modules/task/commands/move-task-to-organisation/move-task-to-organisation.command";
import {
  OrganisationNotConnectedException,
  TaskNotPersonalException,
} from "@repo/core/modules/task/domain/task/task.exceptions";
import { TaskService } from "@repo/core/modules/task/task.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  organisationTables,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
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
