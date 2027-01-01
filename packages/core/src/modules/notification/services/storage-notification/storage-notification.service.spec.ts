import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StorageStatusReadEvent } from "@repo/core/modules/insights/domain/insights/storage-status-read.event";
import {
  NOTIFIED_STORAGE_ALERT_REPOSITORY,
  type NotifiedStorageAlertRepositoryPort,
} from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { StorageNotificationService } from "@repo/core/modules/notification/services/storage-notification/storage-notification.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { CONNECTED_ORGANISATION_ID as ORG } from "@repo/core/test-utils/server-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

type StorageAlert = NonNullable<
  StorageStatusReadEvent["status"]["detail"]
>[number];

const FIRST = "2026-12-01T09:00:00.000Z";
const SECOND = "2026-12-05T09:00:00.000Z";

function alertOf(change: Partial<StorageAlert> = {}): StorageAlert {
  return {
    subject: "conversations",
    bytes: 96,
    limit: 100,
    percent: 96,
    perMonth: 12,
    fullInDays: 4,
    since: FIRST,
    whenFull: "delete",
    ...change,
  };
}

function reads(
  bed: NotificationBed,
  detail: StorageAlert[] | null,
): Promise<void> {
  return bed.module.get(StorageNotificationService).handle(
    new StorageStatusReadEvent(ORG, {
      runningOut: detail === null || detail.length > 0,
      since: FIRST,
      detail,
      pending: [],
    }),
  );
}

function told(bed: NotificationBed): string[] {
  return bed.notifier.notified.map(({ title }) => title);
}

describe("the storage notifications", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-storage-notification-"));
    bed = await bootNotifications(directory, { onDisk: true });
    await bed.connect();
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("tells an owner or an admin once per episode", async () => {
    await reads(bed, [alertOf()]);
    await reads(bed, [alertOf({ bytes: 98 })]);

    expect(bed.notifier.notified).toEqual([
      {
        id: `storage:${ORG}:conversations:${FIRST}`,
        kind: "storage",
        title: "conversations at 96%",
        subtitle: "Northwind",
        body: "The oldest goes.",
        target: { kind: "storage", orgId: ORG },
        sound: true,
      },
    ]);
  });

  it("tells it again when the alert closed, then opened again", async () => {
    await reads(bed, [alertOf()]);
    await reads(bed, []);
    await reads(bed, [alertOf({ since: SECOND })]);

    expect(told(bed)).toHaveLength(2);
  });

  it("tells each subject that runs out", async () => {
    await reads(bed, [alertOf()]);
    await reads(bed, [alertOf(), alertOf({ subject: "disk" })]);

    expect(told(bed)).toEqual(["conversations at 96%", "disk at 96%"]);
  });

  it("stays silent about an episode already told after a relaunch", async () => {
    await reads(bed, [alertOf()]);
    await bed.module.close();
    const relaunched = await bootNotifications(directory, { onDisk: true });
    onTestFinished(() => relaunched.module.close());
    await reads(relaunched, [alertOf()]);

    expect(told(relaunched)).toEqual([]);
  });

  it("tells a member nothing, and counts nothing as told", async () => {
    await reads(bed, null);
    expect(told(bed)).toEqual([]);

    await reads(bed, [alertOf()]);
    expect(told(bed)).toHaveLength(1);
  });

  it("keeps on telling after a read that failed", async () => {
    vi.spyOn(
      bed.module.get<symbol, NotifiedStorageAlertRepositoryPort>(
        NOTIFIED_STORAGE_ALERT_REPOSITORY,
      ),
      "ofOrganisation",
    ).mockRejectedValueOnce(new Error("the database is locked"));

    await expect(reads(bed, [alertOf()])).resolves.toBeUndefined();
    expect(told(bed)).toEqual([]);

    await reads(bed, [alertOf()]);
    expect(told(bed)).toHaveLength(1);
  });

  it("stays silent while the preference is off, and about that episode once it is back on", async () => {
    const preferences = bed.module.get(PreferenceService);
    await preferences.set("deviceNotifications", { "storage-low": false });
    await reads(bed, [alertOf()]);
    await preferences.set("deviceNotifications", {});
    await reads(bed, [alertOf()]);

    expect(told(bed)).toEqual([]);
  });
});
