import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import {
  documentRowsOf,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { recordFlowConversation } from "@repo/core/test-utils/flow-testing";
import {
  bootOrganisations,
  forgetDocumentSettings,
  NORTHWIND_ID,
  type OrganisationBed,
  type OrganisationTables,
  organisationTables,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONVERSATION = documentTaskId(1);
const ORDINARY = documentTaskId(2);
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0010";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000c0011";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";

describe("the flow conversations an earlier version shared", () => {
  let bed: OrganisationBed;
  let tables: OrganisationTables;

  beforeEach(async () => {
    bed = await bootOrganisations({ features: [TASK_ACTIVITY_FEATURE] });
    tables = organisationTables(bed);
  });

  afterEach(async () => {
    await bed.close();
  });

  function pushedIds(name: string): string[] {
    return pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name });
  }

  function deletedRows(name: string, from = 0): string[] {
    return bed.pushed
      .slice(from)
      .flatMap(({ batch }) =>
        batch.mutations
          .filter(
            (mutation) =>
              mutation.name === name &&
              "deletedAt" in mutation.args &&
              mutation.args.deletedAt !== null,
          )
          .map(({ args }) => String(args.id)),
      );
  }

  async function shared(): Promise<void> {
    await bed.connect();
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/plan.md`,
      "# Plan",
    );
    await bed.shareable.scan(CONVERSATION);
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: CONVERSATION,
      path: PLAN,
      commentIds: [COMMENT_ID],
    });
    await vi.waitFor(() => {
      expect(pushedIds("task.save")).toEqual(
        expect.arrayContaining([CONVERSATION, ORDINARY]),
      );
      expect(pushedIds("comment.save")).toContain(COMMENT_ID);
      expect(new Set(pushedIds("document.save")).size).toBe(3);
    });
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/design.pdf`,
      "%PDF-1.7",
    );
    await bed.shareable.scan(CONVERSATION);
    await recordFlowConversation(bed.module, CONVERSATION);
  }

  async function startedAgain(): Promise<void> {
    forgetDocumentSettings(bed, NORTHWIND_ID);
    await bed.module.get(SyncLeaveService).resume();
    await bed.engine.wake(NORTHWIND_ID);
  }

  it("takes them back from the organisation with their comments, documents and activity, and keeps them here, in Personal", async () => {
    await shared();
    const documents = await documentRowsOf(bed, CONVERSATION);
    expect(documents.map(({ path }) => path)).toContain(
      ".verdikt/tasks/fix-the-login/design.pdf",
    );

    await startedAgain();

    await vi.waitFor(() => {
      expect(deletedRows("taskActivity.save")).toEqual([CONVERSATION]);
    });
    expect(deletedRows("task.save")).toEqual([CONVERSATION]);
    expect(deletedRows("commentThread.save")).toEqual([THREAD_ID]);
    expect(deletedRows("comment.save")).toEqual([COMMENT_ID]);
    expect(deletedRows("document.save").toSorted()).toEqual(
      documents.map(({ id }) => id).toSorted(),
    );

    const { orgId, owner } = await bed.personal();
    await expect(
      bed.module.get(TaskService).ownerOf(CONVERSATION),
    ).resolves.toEqual({ orgId, owner });
    await expect(
      tables.comments
        .selectFrom("comment")
        .select(["org_id", "owner", "deleted_at"])
        .where("id", "=", COMMENT_ID)
        .execute(),
    ).resolves.toEqual([{ org_id: orgId, owner, deleted_at: null }]);
    await expect(
      bed.module.get(TaskService).ownerOf(ORDINARY),
    ).resolves.toMatchObject({ orgId: NORTHWIND_ID });
    await expect(
      tables.activities
        .selectFrom("task_activity")
        .select("org_id")
        .where("id", "=", CONVERSATION)
        .execute(),
    ).resolves.toEqual([]);
  });

  it("asks for it once, and keeps asking until the server answered", async () => {
    await shared();
    await bed.module.get(SyncLeaveService).resume();
    await expect(
      tables.sync.selectFrom("sync_withdrawal").select("name").execute(),
    ).resolves.not.toEqual([]);

    await bed.engine.wake(NORTHWIND_ID);
    await vi.waitFor(async () => {
      await expect(
        tables.sync.selectFrom("sync_withdrawal").select("name").execute(),
      ).resolves.toEqual([]);
    });
    const asked = bed.pushed.length;
    await startedAgain();

    expect(deletedRows("task.save", asked)).toEqual([]);
  });

  it("sends nothing of a Personal task, its comments and documents included", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();
    bed.disk.files.set(
      `${bed.taskFolderOf("fix-the-login")}/plan.md`,
      "# Plan",
    );
    await bed.shareable.scan(CONVERSATION);
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: CONVERSATION,
      path: PLAN,
      commentIds: [COMMENT_ID],
    });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toContain(ORDINARY);
    });
    await startedAgain();

    const ids = bed.pushed.flatMap(({ batch }) =>
      batch.mutations.flatMap(({ args }) => [
        String(args.id),
        "taskId" in args ? String(args.taskId) : "",
      ]),
    );
    expect(ids).toContain(ORDINARY);
    expect(ids).not.toContain(CONVERSATION);
    expect(ids).not.toContain(THREAD_ID);
    expect(ids).not.toContain(COMMENT_ID);
  });
});
