import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { describe, expect, it } from "vitest";

const ATTACHED_AT = new Date("2026-11-14T10:00:00.000Z");
const LATER = new Date("2026-11-15T10:00:00.000Z");
const NORTHWIND = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};

function attached(): SyncOrganisationAggregate {
  return SyncOrganisationAggregate.attach({
    ...NORTHWIND,
    clientId: "client-1",
    at: ATTACHED_AT,
  });
}

describe("SyncOrganisationAggregate", () => {
  it("attaches to restamp first, with nothing sent or pulled yet", () => {
    const organisation = attached();

    expect(organisation.id).toBe("client-1");
    expect(organisation.clientId).toBe("client-1");
    expect([organisation.orgId, organisation.owner]).toEqual([
      NORTHWIND.orgId,
      NORTHWIND.owner,
    ]);
    expect(organisation.attached).toBe(true);
    expect(organisation.stage).toBe("restamping");
    expect(organisation.lastMutationId).toBe(0);
    expect(organisation.cursor).toBe(0);
    expect(organisation.lastSyncedAt).toBeNull();
    expect(organisation.detachedAt).toBeNull();
    expect(organisation.isFor(NORTHWIND)).toBe(true);
    expect(organisation.isFor({ ...NORTHWIND, owner: "someone-else" })).toBe(
      false,
    );
  });

  it("moves on to uploading once restamped, and only from restamping", () => {
    const organisation = attached();

    organisation.restamped(LATER, { tasks: 0, documents: 0 });
    expect(organisation.stage).toBe("uploading");
    expect(organisation.updatedAt).toEqual(LATER);

    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
    expect(organisation.updatedAt).toEqual(LATER);
  });

  it("detaches once, remembering when", () => {
    const organisation = attached();

    organisation.detach(LATER);
    organisation.detach(ATTACHED_AT);

    expect(organisation.attached).toBe(false);
    expect(organisation.detachedAt).toEqual(LATER);
  });

  it("detaches when it starts leaving, and keeps when the leave started", () => {
    const organisation = attached();

    organisation.leave(LATER);
    organisation.leave(ATTACHED_AT);

    expect(organisation.attached).toBe(false);
    expect(organisation.leavingAt).toEqual(LATER);
  });

  it("restamps again with the same client when it attaches again", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
    organisation.detach(LATER);

    organisation.reattach(LATER);

    expect(organisation.attached).toBe(true);
    expect(organisation.stage).toBe("restamping");
    expect(organisation.clientId).toBe("client-1");
  });

  it("starts the first upload from nothing, and counts the tasks it will send once restamped", () => {
    const organisation = attached();

    expect(organisation.upload).toEqual({
      since: null,
      phase: "tasks",
      after: null,
      tasks: { sent: 0, total: 0 },
      documents: { sent: 0, total: 0 },
    });
    organisation.restamped(LATER, { tasks: 42, documents: 0 });

    expect(organisation.upload?.tasks).toEqual({ sent: 0, total: 42 });
  });

  it("keeps the position and the last mutation of each page sent, and marks no sync by itself", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 42, documents: 0 });
    const after = { updatedAt: ATTACHED_AT, id: "task-9" };

    organisation.pageUploaded({
      position: { phase: "tasks", after },
      lastMutationId: 10,
      sent: { tasks: 10, documents: 0 },
      at: LATER,
    });

    expect(organisation.upload).toMatchObject({
      phase: "tasks",
      after,
      tasks: { sent: 10, total: 42 },
      documents: { sent: 0, total: 0 },
    });
    expect(organisation.lastMutationId).toBe(10);
    expect(organisation.lastSyncedAt).toBeNull();
  });

  it("counts the documents of a first upload apart from its tasks", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 2, documents: 7 });

    organisation.pageUploaded({
      position: { phase: "markdown", after: null },
      lastMutationId: 3,
      sent: { tasks: 0, documents: 3 },
      at: LATER,
    });

    expect(organisation.upload).toMatchObject({
      tasks: { sent: 0, total: 2 },
      documents: { sent: 3, total: 7 },
    });
  });

  it("goes live once the upload is finished, with no position left", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });

    organisation.uploadFinished(LATER);

    expect(organisation.stage).toBe("live");
    expect(organisation.upload).toBeNull();
    expect(organisation.lastSyncedAt).toEqual(LATER);
  });

  it("follows the server's last mutation after a push and when it realigns, and marks a sync only when asked", () => {
    const organisation = attached();

    organisation.pushed(5, LATER);
    expect([organisation.lastMutationId, organisation.lastSyncedAt]).toEqual([
      5,
      null,
    ]);

    organisation.synced(LATER);
    expect(organisation.lastSyncedAt).toEqual(LATER);

    organisation.realign(3);
    expect(organisation.lastMutationId).toBe(3);
  });

  it("keeps the cursor the server gave after a pull, and marks a sync", () => {
    const organisation = attached();

    organisation.pulled(42, LATER);

    expect([organisation.cursor, organisation.lastSyncedAt]).toEqual([
      42,
      LATER,
    ]);
  });

  it("moves the cursor back to 0 to replay the pull, and keeps when it last synced", () => {
    const organisation = attached();
    organisation.pulled(42, ATTACHED_AT);

    organisation.replay(LATER);

    expect([
      organisation.cursor,
      organisation.lastSyncedAt,
      organisation.updatedAt,
    ]).toEqual([0, ATTACHED_AT, LATER]);
  });

  it("uploads again what changed since it left when it attaches again after going live", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
    organisation.uploadFinished(ATTACHED_AT);
    organisation.detach(LATER);

    organisation.reattach(LATER);

    expect(organisation.upload).toEqual({
      since: LATER,
      phase: "tasks",
      after: null,
      tasks: { sent: 0, total: 0 },
      documents: { sent: 0, total: 0 },
    });
    organisation.restamped(LATER, { tasks: 3, documents: 0 });
    expect(organisation.upload?.tasks.total).toBe(3);
  });

  it("resumes an upload it had not finished when it attaches again without having left, without counting anew", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 42, documents: 0 });
    const position = {
      phase: "threads" as const,
      after: { updatedAt: ATTACHED_AT, id: "thread-1" },
    };
    organisation.pageUploaded({
      position,
      lastMutationId: 42,
      sent: { tasks: 42, documents: 0 },
      at: ATTACHED_AT,
    });

    organisation.reattach(LATER);
    organisation.restamped(LATER, { tasks: 50, documents: 0 });

    expect(organisation.upload).toEqual({
      since: null,
      ...position,
      tasks: { sent: 42, total: 42 },
      documents: { sent: 0, total: 0 },
    });
  });

  it("walks again from where an unfinished upload began when it attaches again after leaving, so what changed in solo goes up", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 42, documents: 0 });
    organisation.pageUploaded({
      position: {
        phase: "threads",
        after: { updatedAt: ATTACHED_AT, id: "thread-1" },
      },
      lastMutationId: 42,
      sent: { tasks: 42, documents: 0 },
      at: ATTACHED_AT,
    });
    organisation.detach(LATER);

    organisation.reattach(LATER);
    organisation.restamped(LATER, { tasks: 50, documents: 0 });

    expect(organisation.upload).toEqual({
      since: null,
      phase: "tasks",
      after: null,
      tasks: { sent: 0, total: 50 },
      documents: { sent: 0, total: 0 },
    });
  });

  it("keeps the earlier bound of an unfinished upload that began at a detach when it leaves again", () => {
    const evenLater = new Date("2026-11-16T10:00:00.000Z");
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
    organisation.uploadFinished(ATTACHED_AT);
    organisation.detach(LATER);
    organisation.reattach(LATER);
    organisation.restamped(LATER, { tasks: 3, documents: 0 });
    organisation.pageUploaded({
      position: {
        phase: "comments",
        after: { updatedAt: LATER, id: "comment-1" },
      },
      lastMutationId: 3,
      sent: { tasks: 3, documents: 0 },
      at: LATER,
    });
    organisation.detach(evenLater);

    organisation.reattach(evenLater);

    expect(organisation.upload).toEqual({
      since: LATER,
      phase: "tasks",
      after: null,
      tasks: { sent: 0, total: 0 },
      documents: { sent: 0, total: 0 },
    });
  });
});
