import { CommentService } from "@repo/core/modules/comment/comment.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  type OrganisationTables,
  organisationTables,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONTOSO = { orgId: "0193f5a0-7c1e-7a00-8000-000000000002", owner: "m2" };
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000c0010";
const COMMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000c0011";
const AT = new Date("2026-11-14T10:00:00.000Z");

function idIn(orgId: string, kind: string): string {
  return `${orgId.slice(0, -4)}${kind}${orgId.slice(-2)}`;
}

function theirTaskId(orgId: string): string {
  return idIn(orgId, "7a");
}

describe("SyncLeaveService", () => {
  let bed: OrganisationBed;
  let tasks: OrganisationTables["tasks"];
  let comments: OrganisationTables["comments"];
  let documents: OrganisationTables["documents"];
  let team: OrganisationTables["team"];
  let sync: OrganisationTables["sync"];
  let activities: OrganisationTables["activities"];

  beforeEach(async () => {
    bed = await bootOrganisations();
    ({ tasks, comments, documents, team, sync, activities } =
      organisationTables(bed));
  });

  afterEach(async () => {
    await bed.close();
  });

  async function inNorthwindAndContoso(): Promise<void> {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await writeCommentThread(bed.commands, {
      threadId: THREAD_ID,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [COMMENT_ID],
    });
    await bed.connect();
    await bed.module.get(SyncMoveService).move({
      taskId: documentTaskId(1),
      orgId: NORTHWIND_ID,
    });
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "comment.save" }),
      ).toEqual([COMMENT_ID]);
    });
    await tasks
      .updateTable("task")
      .set({ org_id: CONTOSO.orgId, owner: CONTOSO.owner })
      .where("id", "=", documentTaskId(2))
      .execute();
    await tasks
      .insertInto("task_outbox")
      .values({
        org_id: CONTOSO.orgId,
        task_id: documentTaskId(2),
        revision: 1,
      })
      .execute();
    await comments
      .insertInto("comment_outbox")
      .values({
        org_id: NORTHWIND_ID,
        kind: "comment",
        row_id: COMMENT_ID,
        revision: 1,
      })
      .execute();
    await bed.preferences.set("currentOrganisation", NORTHWIND_ID);
  }

  async function theirsIn(orgId: string): Promise<void> {
    const taskId = theirTaskId(orgId);
    const threadId = idIn(orgId, "7b");
    await team
      .insertInto("member_task")
      .values({
        id: taskId,
        org_id: orgId,
        owner: "their-member",
        title: "Their task",
        repo_name: "verdikt",
        repo_remote: null,
        branch: null,
        archived_at: null,
        state: "active",
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await team
      .insertInto("member_document")
      .values({
        id: idIn(orgId, "7d"),
        org_id: orgId,
        owner: "their-member",
        task_id: taskId,
        path: "plan.md",
        content_hash: "hash",
        size: 4,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await team
      .insertInto("member_task_outside")
      .values({ org_id: orgId, task_id: idIn(orgId, "7e") })
      .execute();
    await team
      .insertInto("member_document_copy")
      .values({
        task_id: taskId,
        path: "plan.md",
        org_id: orgId,
        content_hash: "hash",
        copied_at: AT,
      })
      .execute();
    await comments
      .insertInto("member_comment_thread")
      .values({
        id: threadId,
        org_id: orgId,
        owner: "their-member",
        task_id: taskId,
        path: "plan.md",
        anchor_json: "{}",
        resolved_at: null,
        resolved_by: null,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
    await comments
      .insertInto("member_comment")
      .values({
        id: idIn(orgId, "7c"),
        org_id: orgId,
        owner: "their-member",
        thread_id: threadId,
        body: "Looks good",
        edited_at: null,
        created_at: AT,
        updated_at: AT,
        deleted_at: null,
      })
      .execute();
    await tasks
      .insertInto("picked_up_task")
      .values({
        task_id: taskId,
        org_id: orgId,
        member_id: "their-member",
        member_name: "Sam",
        title: "Their task",
        repo_name: "verdikt",
        task_folder: null,
        put_down_at: null,
        member_task_state: "active",
        state: "on",
        created_at: AT,
      })
      .execute();
  }

  async function contosoSyncRow(): Promise<void> {
    await sync
      .insertInto("sync_organisation")
      .values({
        org_id: CONTOSO.orgId,
        owner: CONTOSO.owner,
        client_id: "0193f5a0-7c1e-7a00-8000-0000000000c2",
        attached: false,
        stage: "live",
        last_mutation_id: 0,
        cursor: 0,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
  }

  async function orgIdsOf(
    table:
      | "member_task"
      | "member_document"
      | "member_task_outside"
      | "member_document_copy",
  ): Promise<string[]> {
    const rows = await team.selectFrom(table).select("org_id").execute();
    return rows.map(({ org_id }) => org_id);
  }

  async function memberCommentOrgIds(): Promise<string[]> {
    const [threads, all] = await Promise.all([
      comments.selectFrom("member_comment_thread").select("org_id").execute(),
      comments.selectFrom("member_comment").select("org_id").execute(),
    ]);
    return [...threads, ...all].map(({ org_id }) => org_id);
  }

  function disconnect(): Promise<void> {
    return bed.commands.execute(new DisconnectCommand({ orgId: NORTHWIND_ID }));
  }

  it("gives my tasks, comments and documents of the organisation back to Personal", async () => {
    await inNorthwindAndContoso();

    await disconnect();

    const { orgId, owner } = await bed.personal();
    const personal = { org_id: orgId, owner };
    await expect(
      tasks
        .selectFrom("task")
        .select(["org_id", "owner"])
        .where("id", "=", documentTaskId(1))
        .executeTakeFirst(),
    ).resolves.toEqual(personal);
    await expect(
      comments
        .selectFrom("comment_thread")
        .select(["org_id", "owner"])
        .execute(),
    ).resolves.toEqual([personal]);
    await expect(
      comments.selectFrom("comment").select(["org_id", "owner"]).execute(),
    ).resolves.toEqual([personal]);
    await expect(
      documents
        .selectFrom("document")
        .select(["org_id", "owner"])
        .where("task_id", "=", documentTaskId(1))
        .execute(),
    ).resolves.toEqual([personal]);
  });

  it("drops what still waited to reach the organisation, and leaves another organisation alone", async () => {
    await inNorthwindAndContoso();
    await activities
      .insertInto("task_activity_outbox")
      .values([
        { org_id: NORTHWIND_ID, task_id: documentTaskId(1), revision: 1 },
        { org_id: CONTOSO.orgId, task_id: documentTaskId(2), revision: 1 },
      ])
      .onConflict((conflict) => conflict.doNothing())
      .execute();

    await disconnect();

    await expect(
      tasks.selectFrom("task_outbox").select(["org_id", "task_id"]).execute(),
    ).resolves.toEqual([{ org_id: CONTOSO.orgId, task_id: documentTaskId(2) }]);
    await expect(
      activities
        .selectFrom("task_activity_outbox")
        .select(["org_id", "task_id"])
        .execute(),
    ).resolves.toEqual([{ org_id: CONTOSO.orgId, task_id: documentTaskId(2) }]);
    await expect(
      comments.selectFrom("comment_outbox").select("org_id").execute(),
    ).resolves.toEqual([]);
    await expect(
      documents
        .selectFrom("document_outbox")
        .select("org_id")
        .where("org_id", "=", NORTHWIND_ID)
        .execute(),
    ).resolves.toEqual([]);
    await expect(
      tasks
        .selectFrom("task")
        .select(["org_id", "owner"])
        .where("id", "=", documentTaskId(2))
        .executeTakeFirst(),
    ).resolves.toEqual({ org_id: CONTOSO.orgId, owner: CONTOSO.owner });
  });

  it("never sends a write that waited at Disconnect, and keeps the task in Personal, shown once, when the same member signs in again (#334)", async () => {
    await inNorthwindAndContoso();
    await tasks
      .updateTable("task")
      .set({ title: "Fix the login, offline", updated_at: AT })
      .where("id", "=", documentTaskId(1))
      .execute();
    await tasks
      .insertInto("task_outbox")
      .values({ org_id: NORTHWIND_ID, task_id: documentTaskId(1), revision: 2 })
      .execute();

    await disconnect();
    const before = bed.pushed.length;
    await bed.connect();

    const again = bed.pushed.slice(before);
    expect(
      pushedRows(again, { orgId: NORTHWIND_ID, name: "task.save" }),
    ).not.toContain(documentTaskId(1));
    expect(
      pushedRows(again, { orgId: NORTHWIND_ID, name: "comment.save" }),
    ).not.toContain(COMMENT_ID);
    const { orgId, owner } = await bed.personal();
    await expect(
      tasks
        .selectFrom("task")
        .select(["org_id", "owner", "title"])
        .where("id", "=", documentTaskId(1))
        .execute(),
    ).resolves.toEqual([
      { org_id: orgId, owner, title: "Fix the login, offline" },
    ]);
    await expect(
      team
        .selectFrom("member_task")
        .select("id")
        .where("id", "=", documentTaskId(1))
        .execute(),
    ).resolves.toEqual([]);
  });

  it("shows Personal when the organisation left was the current one", async () => {
    await inNorthwindAndContoso();

    await disconnect();

    await expect(
      bed.preferences.get("currentOrganisation"),
    ).resolves.toBeNull();
    await expect(bed.server.connection(NORTHWIND_ID)).resolves.toBeNull();
  });

  it("takes what other members of the organisation share off this device, and leaves another organisation's", async () => {
    await inNorthwindAndContoso();
    await theirsIn(NORTHWIND_ID);
    await theirsIn(CONTOSO.orgId);

    await disconnect();

    await expect(orgIdsOf("member_task")).resolves.toEqual([CONTOSO.orgId]);
    await expect(orgIdsOf("member_document")).resolves.toEqual([CONTOSO.orgId]);
    await expect(orgIdsOf("member_task_outside")).resolves.toEqual([
      CONTOSO.orgId,
    ]);
    await expect(orgIdsOf("member_document_copy")).resolves.toEqual([
      CONTOSO.orgId,
    ]);
    await expect(memberCommentOrgIds()).resolves.toEqual([
      CONTOSO.orgId,
      CONTOSO.orgId,
    ]);
  });

  it("turns off the tasks picked up in the organisation and forgets them, keeping their worktrees", async () => {
    await inNorthwindAndContoso();
    await theirsIn(NORTHWIND_ID);
    await theirsIn(CONTOSO.orgId);
    const turnOffAll = vi.spyOn(bed.module.get(SessionService), "turnOffAll");

    await disconnect();

    expect(turnOffAll).toHaveBeenCalledWith(theirTaskId(NORTHWIND_ID));
    expect(turnOffAll).not.toHaveBeenCalledWith(theirTaskId(CONTOSO.orgId));
    await expect(
      tasks.selectFrom("picked_up_task").select("org_id").execute(),
    ).resolves.toEqual([{ org_id: CONTOSO.orgId }]);
  });

  it("forgets the organisation's sync row and session, and leaves another organisation's row", async () => {
    await inNorthwindAndContoso();
    await contosoSyncRow();

    await disconnect();

    await expect(
      sync.selectFrom("sync_organisation").select("org_id").execute(),
    ).resolves.toEqual([{ org_id: CONTOSO.orgId }]);
    await expect(bed.server.connections()).resolves.toEqual([]);
  });

  it("finishes at the next start a leave cut short, without doing anything twice", async () => {
    await inNorthwindAndContoso();
    await theirsIn(NORTHWIND_ID);
    vi.spyOn(
      bed.module.get(TeamService),
      "leaveOrganisation",
    ).mockRejectedValueOnce(new Error("the app quit"));
    await expect(disconnect()).rejects.toThrow("the app quit");
    await expect(
      sync
        .selectFrom("sync_organisation")
        .select(["org_id", "attached"])
        .where("leaving_at", "is not", null)
        .execute(),
    ).resolves.toEqual([{ org_id: NORTHWIND_ID, attached: false }]);

    await bed.module.get(SyncLeaveService).resume();

    const { orgId, owner } = await bed.personal();
    await expect(
      tasks.selectFrom("task").select(["id", "org_id", "owner"]).execute(),
    ).resolves.toEqual([
      { id: documentTaskId(1), org_id: orgId, owner },
      { id: documentTaskId(2), org_id: CONTOSO.orgId, owner: CONTOSO.owner },
    ]);
    await expect(orgIdsOf("member_task")).resolves.toEqual([]);
    await expect(
      sync.selectFrom("sync_organisation").select("org_id").execute(),
    ).resolves.toEqual([]);
  });

  it("stays detached when a run under way saves after the leave started, and the leave is cut short", async () => {
    await inNorthwindAndContoso();
    await bed.engine.wake(NORTHWIND_ID);
    const pushStarted = Promise.withResolvers<undefined>();
    const sessionForgotten = Promise.withResolvers<undefined>();
    const push = bed.server.pushMutations.bind(bed.server);
    vi.spyOn(bed.server, "pushMutations").mockImplementationOnce(
      async (input) => {
        const answer = await push(input);
        pushStarted.resolve(undefined);
        await sessionForgotten.promise;
        return answer;
      },
    );
    const forget = bed.server.disconnect.bind(bed.server);
    vi.spyOn(bed.server, "disconnect").mockImplementationOnce(async (orgId) => {
      await forget(orgId);
      sessionForgotten.resolve(undefined);
    });
    vi.spyOn(
      bed.module.get(TeamService),
      "leaveOrganisation",
    ).mockRejectedValueOnce(new Error("the app quit"));
    await comments
      .insertInto("comment_outbox")
      .values({
        org_id: NORTHWIND_ID,
        kind: "comment",
        row_id: COMMENT_ID,
        revision: 2,
      })
      .execute();
    const run = bed.engine.wake(NORTHWIND_ID);
    await pushStarted.promise;

    await expect(disconnect()).rejects.toThrow("the app quit");
    await run;

    await expect(
      sync
        .selectFrom("sync_organisation")
        .select(["org_id", "attached"])
        .where("leaving_at", "is not", null)
        .execute(),
    ).resolves.toEqual([{ org_id: NORTHWIND_ID, attached: false }]);
  });

  it("leaves each module as it was when its part of the leave runs again", async () => {
    await inNorthwindAndContoso();
    await theirsIn(NORTHWIND_ID);
    await theirsIn(CONTOSO.orgId);
    await disconnect();
    const before = await everything();

    const personal = await bed.personal();
    await bed.module.get(TaskService).leaveOrganisation(NORTHWIND_ID, personal);
    await bed.module
      .get(CommentService)
      .leaveOrganisation(NORTHWIND_ID, personal);
    await bed.module
      .get(ShareableDocumentService)
      .leaveOrganisation(NORTHWIND_ID, personal);
    await bed.module.get(TeamService).leaveOrganisation(NORTHWIND_ID);

    await expect(everything()).resolves.toEqual(before);
  });

  async function everything(): Promise<unknown[]> {
    return Promise.all([
      tasks.selectFrom("task").selectAll().orderBy("id").execute(),
      tasks.selectFrom("task_outbox").selectAll().execute(),
      tasks.selectFrom("picked_up_task").selectAll().execute(),
      comments.selectFrom("comment").selectAll().execute(),
      comments.selectFrom("comment_thread").selectAll().execute(),
      comments.selectFrom("comment_outbox").selectAll().execute(),
      memberCommentOrgIds(),
      documents.selectFrom("document").selectAll().orderBy("id").execute(),
      documents.selectFrom("document_outbox").selectAll().execute(),
      orgIdsOf("member_task"),
      orgIdsOf("member_document"),
      orgIdsOf("member_task_outside"),
      orgIdsOf("member_document_copy"),
    ]);
  }
});
