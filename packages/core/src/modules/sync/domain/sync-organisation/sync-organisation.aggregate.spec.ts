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

function live(): SyncOrganisationAggregate {
  const organisation = attached();
  organisation.restamped(ATTACHED_AT, { tasks: 1, documents: 0 });
  organisation.uploadFinished(ATTACHED_AT);
  organisation.pushed(9, ATTACHED_AT);
  organisation.pulled(40, ATTACHED_AT);
  return organisation;
}

function sentAgain(organisation: SyncOrganisationAggregate, at: Date): void {
  organisation.queuedAgain(at);
  organisation.sendsAgain(at, { tasks: 1, documents: 0 });
  organisation.sentAgain(at);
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

  it("uploads from the instant it began to detach when that detach was cut short", () => {
    const organisation = attached();
    organisation.restamped(ATTACHED_AT, { tasks: 0, documents: 0 });
    organisation.uploadFinished(ATTACHED_AT);

    organisation.detaching(ATTACHED_AT);
    organisation.detaching(LATER);

    expect(organisation.attached).toBe(true);
    expect(organisation.stage).toBe("restamping");
    organisation.detach(LATER);
    organisation.reattach(LATER);
    expect(organisation.uploadSince).toEqual(ATTACHED_AT);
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

  it("uploads what is not deleted the first time, then what changed since it left, and everything with its deletions while no upload has finished", () => {
    const organisation = attached();
    expect(organisation.uploadSince).toBeNull();

    organisation.detach(ATTACHED_AT);
    organisation.reattach(LATER);
    expect(organisation.uploadSince).toEqual(new Date(0));

    organisation.uploadFinished(LATER);
    organisation.detach(LATER);
    organisation.reattach(LATER);
    expect(organisation.uploadSince).toEqual(LATER);
  });

  describe("the numbers left unanswered", () => {
    it("trusts a number that only ever carried the same write", () => {
      const organisation = attached();

      expect(organisation.sending([{ id: 1, write: "a" }])).toBe(true);
      expect(organisation.sending([{ id: 1, write: "a" }])).toBe(false);

      expect(organisation.doubts({ id: 1, write: "a" })).toBe(false);
      expect(organisation.doubts({ id: 1, write: "b" })).toBe(true);
    });

    it("goes on doubting a number that carried two writes, whichever it carries again", () => {
      const organisation = attached();
      organisation.sending([{ id: 1, write: "a" }]);

      expect(organisation.sending([{ id: 1, write: "b" }])).toBe(true);
      expect(organisation.sending([{ id: 1, write: "a" }])).toBe(false);

      expect(organisation.doubts({ id: 1, write: "a" })).toBe(true);
      expect(organisation.doubts({ id: 1, write: "b" })).toBe(true);
    });

    it("forgets only the numbers the server reached, since an older push may still give out the others", () => {
      const organisation = attached();
      organisation.sending([
        { id: 1, write: "a" },
        { id: 2, write: "b" },
      ]);

      organisation.realign(1);

      expect(organisation.lastMutationId).toBe(1);
      expect(organisation.unanswered).toEqual([{ id: 2, write: "b" }]);
    });

    it("proves a write from the cursor its first number left with, until every number is answered", () => {
      const organisation = SyncOrganisationAggregate.attach({
        ...NORTHWIND,
        clientId: "client-1",
        at: ATTACHED_AT,
      });
      organisation.pulled(4, ATTACHED_AT);

      organisation.keepProof();
      organisation.sending([{ id: 1, write: "a" }]);
      organisation.pulled(9, ATTACHED_AT);
      organisation.keepProof();
      const unanswered = organisation.proofStart;
      organisation.replay(ATTACHED_AT);
      const replayed = organisation.proofStart;
      organisation.pulled(9, ATTACHED_AT);
      organisation.realign(1);

      expect([unanswered, replayed, organisation.proofStart]).toEqual([
        4, 0, 9,
      ]);
    });

    it("goes back to read again what it skipped, and never forward", () => {
      const organisation = attached();
      organisation.pulled(9, ATTACHED_AT);

      organisation.rewind(4);
      organisation.rewind(7);

      expect(organisation.cursor).toBe(4);
    });

    it("doubts every number of a row an older version wrote, until the server answers once", () => {
      const organisation = new SyncOrganisationAggregate({
        id: "client-1",
        props: {
          ...NORTHWIND,
          attached: true,
          stage: "live",
          upload: null,
          lastMutationId: 4,
          unanswered: null,
          seen: null,
          resend: null,
          resends: { inARow: 0, startedAt: null, owedAt: null, endedAt: null },
          provenFrom: null,
          cursor: 0,
          lastSyncedAt: null,
          detachedAt: null,
          leavingAt: null,
        },
        createdAt: ATTACHED_AT,
        updatedAt: ATTACHED_AT,
      });
      const write = { id: 5, write: "a" };

      expect(organisation.sending([write])).toBe(false);
      expect(organisation.keepProof()).toBe(true);
      expect(organisation.keepProof()).toBe(false);
      expect(organisation.provenFrom).toBe(0);
      expect(organisation.unanswered).toBeNull();
      expect(organisation.doubts(write)).toBe(true);

      organisation.realign(5);

      expect(organisation.unanswered).toEqual([]);
    });
  });

  it.each<[string, (organisation: SyncOrganisationAggregate) => void]>([
    ["an attachment again", (row) => row.reattach(LATER)],
    ["the end of an upload", (row) => row.uploadFinished(LATER)],
    ["a push", (row) => row.pushed(1, LATER)],
    ["a sync", (row) => row.synced(LATER)],
    ["a pull", (row) => row.pulled(1, LATER)],
    ["a detachment", (row) => row.detach(LATER)],
  ])("is dated by %s", (_change, change) => {
    const organisation = attached();

    change(organisation);

    expect(organisation.updatedAt).toEqual(LATER);
  });

  describe("facing a server that went back in time", () => {
    const EPOCH = { id: "epoch-2", seq: 3 };
    const MINUTE_MS = 60_000;

    function after(minutes: number): Date {
      return new Date(LATER.getTime() + minutes * MINUTE_MS);
    }

    function rolledBack(
      organisation: SyncOrganisationAggregate,
      at: Date,
    ): boolean {
      return organisation.rolledBack({
        epoch: EPOCH,
        lastMutationId: 4,
        reached: 20,
        at,
      });
    }

    it("queues everything, reads the server from its start, then sends", () => {
      const organisation = live();

      expect(rolledBack(organisation, LATER)).toBe(true);
      expect(organisation).toMatchObject({
        seen: EPOCH,
        lastMutationId: 4,
        cursor: 0,
        mustQueue: true,
      });
      organisation.queuedAgain(LATER);
      expect(organisation).toMatchObject({
        mustQueue: false,
        readsFirst: true,
      });
      organisation.sendsAgain(LATER, { tasks: 1, documents: 0 });
      expect(organisation).toMatchObject({
        readsFirst: false,
        resend: { phase: "sending" },
      });
      expect(organisation.sentAgain(LATER)).toBe(true);
      expect(organisation.resend).toBeNull();
      expect(organisation.resends.endedAt).toEqual(LATER);
      expect(organisation.sentAgain(LATER)).toBe(false);
    });

    it("owes the next resends, each after a wait twice as long", () => {
      const organisation = live();
      rolledBack(organisation, LATER);
      sentAgain(organisation, LATER);

      expect(rolledBack(organisation, after(1))).toBe(false);
      expect(rolledBack(organisation, after(2))).toBe(false);
      expect(organisation.owesResend).toBe(true);
      expect(organisation.resends.owedAt).toEqual(after(10));
      expect(organisation.startOwed(after(9))).toBe(false);
      expect(organisation.startOwed(after(10))).toBe(true);
      sentAgain(organisation, after(10));

      rolledBack(organisation, after(11));
      expect(organisation.resends.owedAt).toEqual(after(30));
    });

    it("answers at once again after two quiet days, or a clock set back", () => {
      const quiet = live();
      rolledBack(quiet, LATER);
      sentAgain(quiet, LATER);
      expect(rolledBack(quiet, after(48 * 60))).toBe(true);
      expect(quiet.resends.inARow).toBe(1);

      const setBack = live();
      rolledBack(setBack, after(60));
      sentAgain(setBack, after(60));
      expect(rolledBack(setBack, LATER)).toBe(true);
    });
  });
});
