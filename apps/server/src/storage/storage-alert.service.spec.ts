import type { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { CoreConfigService } from "@repo/core/modules/config/config.service";
import { beforeEach, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import type {
  AlertsToMove,
  OpenStorageAlert,
} from "~/storage/database/storage-alert.repository.port";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import type {
  SnapshotsSince,
  StorageSnapshot,
  StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import { StorageAlertChangedEvent } from "~/storage/domain/storage-alert/storage-alert-changed.event";
import {
  NO_STORAGE_LIMIT,
  type StorageLimit,
} from "~/storage/domain/storage-limit/storage-limit";
import type { StoragePolicy } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

import { StorageAlertService } from "./storage-alert.service";

const ORGANIZATION = "org-1";

const NOW = new Date("2026-12-30T10:00:00.000Z");

const CHANGED = new StorageAlertChangedEvent(ORGANIZATION);

class FakeAlerts {
  public readonly moves: AlertsToMove[] = [];

  public refusals = 0;

  #open: OpenStorageAlert[] = [];

  public open(organizationId: string): Promise<OpenStorageAlert[]> {
    return Promise.resolve(organizationId === ORGANIZATION ? this.#open : []);
  }

  public move(moved: AlertsToMove): Promise<void> {
    if (this.refusals > 0) {
      this.refusals -= 1;
      return Promise.reject(new Error("the database is gone"));
    }
    this.moves.push(moved);
    this.#open = [
      ...this.#open.filter(({ subject }) => !moved.closed.includes(subject)),
      ...moved.opened.map((subject) => ({ subject, since: moved.at })),
    ];
    return Promise.resolve();
  }
}

let alerts: FakeAlerts;
let policies: StoragePolicy[];
let snapshots: StorageSnapshot[];
let asked: SnapshotsSince[];
let published: unknown[];
let store: InMemoryBlobStoreAdapter;
let watchesDisk: boolean;
let limit: StorageLimit;

function policyOf(
  kind: StoredKindName,
  changes: Partial<StoragePolicy> = {},
): StoragePolicy {
  return {
    kind,
    keep: true,
    maxAgeDays: null,
    maxBytes: 100,
    revision: 1,
    confirmed: true,
    afterArchiveDays: null,
    whenFull: "delete",
    pending: null,
    ...changes,
  };
}

function serviceOf(): StorageAlertService {
  return new StorageAlertService(
    alerts,
    {
      all: () => Promise.resolve(policies),
    } as unknown as StoragePolicyRepositoryPort,
    {
      since: (since: SnapshotsSince) => {
        asked.push(since);
        return Promise.resolve(snapshots);
      },
    } as unknown as StorageSnapshotRepositoryPort,
    { organizationId: () => ORGANIZATION } as AccountsService,
    new ClockService({
      now: () => NOW,
      elapsed: () => 0,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
    {
      publish: (event: unknown) => {
        published.push(event);
      },
    } as unknown as EventBus,
    { getDiskAlert: () => watchesDisk } as unknown as CoreConfigService,
    new BlobStoreService(store),
    { find: () => Promise.resolve(limit) },
  );
}

function measuredAt(bytes: number, day = "2026-12-30"): void {
  snapshots.push({ day, kind: "documents", bytes, count: 1, heldBytes: null });
}

beforeEach(() => {
  alerts = new FakeAlerts();
  policies = [policyOf("documents")];
  snapshots = [];
  asked = [];
  published = [];
  store = new InMemoryBlobStoreAdapter();
  watchesDisk = true;
  limit = NO_STORAGE_LIMIT;
});

describe("StorageAlertService.measured", () => {
  it("measures each kind by its last snapshot and its growth, over the last thirty days", async () => {
    policies = [
      policyOf("documents"),
      policyOf("comments", { keep: false }),
      policyOf("load", { maxBytes: null }),
    ];
    measuredAt(10, "2026-12-28");
    measuredAt(30, "2026-12-30");

    await expect(serviceOf().measured()).resolves.toEqual([
      {
        subject: "documents",
        bytes: 30,
        limit: 100,
        perMonth: 300,
        whenFull: "delete",
      },
      {
        subject: "comments",
        bytes: 0,
        limit: null,
        perMonth: null,
        whenFull: "delete",
      },
      {
        subject: "load",
        bytes: 0,
        limit: null,
        perMonth: null,
        whenFull: "delete",
      },
      {
        subject: "total",
        bytes: 30,
        limit: null,
        perMonth: 300,
        whenFull: "delete",
      },
    ]);
    expect(asked).toEqual([
      { organizationId: ORGANIZATION, day: "2026-12-01" },
    ]);
  });

  it("measures the disk by what it has left, and its growth by every kind together", async () => {
    store.limitTo({ total: 1000, free: 400 });
    snapshots = [
      {
        day: "2026-12-28",
        kind: "documents",
        bytes: 10,
        count: 1,
        heldBytes: null,
      },
      { day: "2026-12-28", kind: "load", bytes: 10, count: 1, heldBytes: null },
      {
        day: "2026-12-30",
        kind: "documents",
        bytes: 20,
        count: 1,
        heldBytes: null,
      },
      { day: "2026-12-30", kind: "load", bytes: 20, count: 1, heldBytes: null },
    ];

    const measured = await serviceOf().measured();

    expect(measured.at(-1)).toEqual({
      subject: "disk",
      bytes: 600,
      limit: 1000,
      perMonth: 300,
      whenFull: "stop",
    });
  });

  it("leaves the disk out when the operator turned its alert off", async () => {
    store.limitTo({ total: 1000, free: 0 });
    watchesDisk = false;

    const measured = await serviceOf().measured();

    expect(measured.map(({ subject }) => subject)).toEqual([
      "documents",
      "total",
    ]);
  });

  it("measures a kind and the organization by the limits someone asked, even while they wait", async () => {
    const effectiveAt = new Date("2027-01-05T10:00:00.000Z");
    const pending = { effectiveAt, bytes: 10, count: 1 };
    policies = [
      policyOf("documents", {
        pending: {
          ...pending,
          limits: {
            keep: true,
            maxAgeDays: null,
            afterArchiveDays: null,
            maxBytes: 40,
            whenFull: "delete",
          },
        },
      }),
    ];
    limit = {
      maxBytes: null,
      revision: 1,
      pending: { maxBytes: 60, effectiveAt },
    };

    await expect(serviceOf().measured()).resolves.toMatchObject([
      { subject: "documents", limit: 40 },
      { subject: "total", limit: 60 },
    ]);
  });
});

describe("StorageAlertService", () => {
  it("says of each kind what happens past its limit, and of the organization whether deleting makes room", async () => {
    policies = [
      policyOf("documents", { whenFull: "stop" }),
      policyOf("comments"),
    ];
    limit = { maxBytes: 20, revision: 1, pending: null };
    measuredAt(19);
    await expect(serviceOf().measured()).resolves.toMatchObject([
      { subject: "documents", whenFull: "stop" },
      { subject: "comments", whenFull: "delete" },
      { subject: "total", whenFull: "delete" },
    ]);

    measuredAt(20);
    const measured = await serviceOf().measured();
    expect(measured.at(-1)).toMatchObject({
      subject: "total",
      whenFull: "stop",
    });
  });

  it("tells that an open alert says something else of the same share", async () => {
    const service = serviceOf();
    measuredAt(85);
    await service.refresh();
    published = [];

    policies = [policyOf("documents", { whenFull: "stop" })];
    await service.refresh();

    expect(published).toEqual([CHANGED]);
  });
});

describe("StorageAlertService.refresh", () => {
  it("opens an alert at 80%, keeps it while it lasts, and closes it below", async () => {
    const service = serviceOf();
    measuredAt(79);
    await service.refresh();
    expect(alerts.moves).toEqual([]);

    measuredAt(80);
    await service.refresh();
    await service.refresh();
    measuredAt(79);
    await service.refresh();
    await service.refresh();

    const moved = { organizationId: ORGANIZATION, at: NOW };
    expect(alerts.moves).toEqual([
      { ...moved, opened: ["documents"], closed: [] },
      { ...moved, opened: [], closed: ["documents"] },
    ]);
    expect(published).toEqual([CHANGED, CHANGED]);
    await expect(service.open()).resolves.toEqual([]);
  });

  it("tells that an open alert shows another share, and nothing for the same one", async () => {
    const service = serviceOf();
    measuredAt(85);
    await service.refresh();
    published = [];

    await service.refresh();
    expect(published).toEqual([]);

    measuredAt(90);
    await service.refresh();
    expect(published).toEqual([CHANGED]);
    expect(alerts.moves).toHaveLength(1);
  });

  it("tells nothing of a share that moves below 80%", async () => {
    const service = serviceOf();
    measuredAt(10);
    await service.refresh();
    measuredAt(70);
    await service.refresh();

    expect(published).toEqual([]);
  });

  it("opens nothing again, and tells nothing, after a restart in the middle of an alert", async () => {
    measuredAt(85);
    await serviceOf().refresh();
    published = [];

    await serviceOf().refresh();

    expect(alerts.moves).toHaveLength(1);
    expect(published).toEqual([]);
  });

  it("closes the alert of a kind whose limit was lifted, and leaves the disk's open", async () => {
    store.limitTo({ total: 100, free: 0 });
    measuredAt(85);
    const service = serviceOf();
    await service.refresh();

    policies = [policyOf("documents", { maxBytes: null })];
    await service.refresh();

    await expect(service.open()).resolves.toEqual([
      { subject: "disk", since: NOW },
    ]);
  });

  it("opens and tells, the next time, an alert it could not write", async () => {
    const service = serviceOf();
    measuredAt(85);
    alerts.refusals = 1;
    await expect(service.refresh()).rejects.toThrow("the database is gone");
    expect(published).toEqual([]);

    await service.refresh();

    expect(alerts.moves).toHaveLength(1);
    expect(published).toEqual([CHANGED]);
  });
});
