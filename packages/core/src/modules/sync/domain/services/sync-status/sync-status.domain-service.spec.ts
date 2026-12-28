import { SyncStatusDomainService } from "@repo/core/modules/sync/domain/services/sync-status/sync-status.domain-service";
import type {
  SyncFacts,
  SyncUpload,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import { describe, expect, it } from "vitest";

const CONNECTED: SyncFacts = {
  connected: true,
  link: "reachable",
  compatible: true,
  upload: null,
  waiting: 0,
  pending: false,
  behind: false,
  lastSyncedAt: null,
  unsent: { count: 0, waiting: 0, version: 0, trouble: false },
  unsentElsewhere: [],
  live: true,
  restored: null,
};

function uploading(
  tasks: [number, number],
  documents: [number, number],
): SyncUpload {
  return {
    again: false,
    tasks: { sent: tasks[0], total: tasks[1] },
    documents: { sent: documents[0], total: documents[1] },
  };
}

describe("SyncStatusDomainService", () => {
  const sync = new SyncStatusDomainService();

  it("is solo while no server is connected, whatever else it knows", () => {
    expect(
      sync.statusOf({
        ...CONNECTED,
        connected: false,
        link: "unreachable",
        compatible: false,
        upload: uploading([1, 10], [0, 0]),
      }),
    ).toEqual({ state: "solo" });
  });

  it("is offline while the server is unreachable, with the changes waiting and the last sync", () => {
    expect(
      sync.statusOf({
        ...CONNECTED,
        link: "unreachable",
        compatible: false,
        upload: uploading([1, 10], [0, 0]),
        waiting: 3,
        lastSyncedAt: "2026-11-20T09:00:00.000Z",
      }),
    ).toEqual({
      state: "offline",
      waiting: 3,
      lastSyncedAt: "2026-11-20T09:00:00.000Z",
    });
  });

  it("is paused while the versions do not go together, with the changes waiting", () => {
    expect(
      sync.statusOf({
        ...CONNECTED,
        compatible: false,
        upload: uploading([1, 10], [0, 0]),
        waiting: 2,
      }),
    ).toEqual({ state: "paused", waiting: 2 });
  });

  it("is uploading while some of the first upload is not sent, with a whole percent rounded down", () => {
    expect(
      sync.statusOf({ ...CONNECTED, upload: uploading([18, 42], [12, 37]) }),
    ).toEqual({
      state: "uploading",
      again: false,
      tasks: { sent: 18, total: 42 },
      documents: { sent: 12, total: 37 },
      percent: 37,
    });
  });

  it("counts the documents alone while there are no tasks to send", () => {
    expect(
      sync.statusOf({ ...CONNECTED, upload: uploading([0, 0], [1, 4]) }),
    ).toMatchObject({ state: "uploading", percent: 25 });
  });

  it("never says 100% before the last item is sent", () => {
    expect(
      sync.statusOf({ ...CONNECTED, upload: uploading([999, 1000], [0, 0]) }),
    ).toMatchObject({ state: "uploading", percent: 99 });
  });

  it("stays uploading at 99% once every task is sent, while the threads and comments still go up", () => {
    expect(
      sync.statusOf({ ...CONNECTED, upload: uploading([42, 42], [0, 0]) }),
    ).toEqual({
      state: "uploading",
      again: false,
      tasks: { sent: 42, total: 42 },
      documents: { sent: 0, total: 0 },
      percent: 99,
    });
  });

  it("is uploading at 0% while the engine has not counted what it sends yet", () => {
    expect(
      sync.statusOf({ ...CONNECTED, upload: uploading([0, 0], [0, 0]) }),
    ).toMatchObject({ state: "uploading", percent: 0 });
  });

  it("is uploading rather than syncing while the first upload runs and its echo is not pulled", () => {
    expect(
      sync.statusOf({
        ...CONNECTED,
        upload: uploading([1, 10], [0, 0]),
        pending: true,
        behind: true,
      }),
    ).toMatchObject({ state: "uploading" });
  });

  it.each([
    ["a write waits in an outbox", { pending: true, behind: false }],
    [
      "the pull has not reached what the server announced",
      { pending: false, behind: true },
    ],
  ])("is syncing while %s", (_why, facts) => {
    expect(sync.statusOf({ ...CONNECTED, ...facts })).toEqual({
      state: "syncing",
    });
  });

  it.each([
    { facts: { link: "unreachable" }, trouble: false, waiting: 4 },
    { facts: { compatible: false }, trouble: false, waiting: 4 },
    { facts: {}, trouble: true, waiting: 4 },
    { facts: {}, trouble: false, waiting: 0 },
  ] as const)(
    "says what waits while $facts and trouble $trouble: $waiting",
    ({ facts, trouble, waiting }) => {
      const read: SyncFacts = {
        ...CONNECTED,
        ...facts,
        unsent: { count: 1, waiting: 4, version: 2, trouble },
      };

      expect(sync.unsentOf(read, sync.statusOf(read))).toEqual({
        ...read.unsent,
        waiting,
      });
    },
  );

  it("is synced once every outbox is empty and the pull reached what the server announced", () => {
    expect(sync.statusOf(CONNECTED)).toEqual({ state: "synced" });
  });
});
