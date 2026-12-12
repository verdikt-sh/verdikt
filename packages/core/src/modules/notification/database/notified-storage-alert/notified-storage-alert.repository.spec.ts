import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { NOTIFICATION_DB } from "@repo/core/modules/notification/database/notification.tables";
import { NotifiedStorageAlertRepository } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository";
import {
  NOTIFIED_STORAGE_ALERT_REPOSITORY,
  type NotifiedStorageAlertRepositoryPort,
} from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(NOTIFICATION_DB),
    {
      provide: NOTIFIED_STORAGE_ALERT_REPOSITORY,
      useClass: NotifiedStorageAlertRepository,
    },
  ],
})
class NotifiedStorageAlertFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const SINCE = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");

describe.runIf(testDatabaseKind() === "sqlite")(
  "NotifiedStorageAlertRepository, on SQLite only: the notified_storage_alert table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let alerts: NotifiedStorageAlertRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [NotifiedStorageAlertFixtureModule],
      }));
      alerts = module.get<symbol, NotifiedStorageAlertRepositoryPort>(
        NOTIFIED_STORAGE_ALERT_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the alerts of one organisation as they were kept", async () => {
      const disk = NotifiedStorageAlertAggregate.of({
        orgId: ORG,
        subject: "disk",
        since: SINCE,
      });
      const load = NotifiedStorageAlertAggregate.of({
        orgId: ORG,
        subject: "load",
        since: LATER,
      });
      await alerts.save([
        load,
        disk,
        NotifiedStorageAlertAggregate.of({
          orgId: OTHER_ORG,
          subject: "disk",
          since: LATER,
        }),
      ]);

      await expect(alerts.ofOrganisation(ORG)).resolves.toEqual([disk, load]);
    });

    it("keeps the last episode of a subject alone", async () => {
      await alerts.save([
        NotifiedStorageAlertAggregate.of({
          orgId: ORG,
          subject: "disk",
          since: SINCE,
        }),
      ]);
      await alerts.save([
        NotifiedStorageAlertAggregate.of({
          orgId: ORG,
          subject: "disk",
          since: LATER,
        }),
      ]);

      await expect(alerts.ofOrganisation(ORG)).resolves.toEqual([
        NotifiedStorageAlertAggregate.of({
          orgId: ORG,
          subject: "disk",
          since: LATER,
        }),
      ]);
    });

    it("finds one by its id, and deletes it", async () => {
      const disk = NotifiedStorageAlertAggregate.of({
        orgId: ORG,
        subject: "disk",
        since: SINCE,
      });
      await alerts.save(disk);

      await expect(alerts.getById(disk.id)).resolves.toEqual(disk);
      await expect(alerts.findAll()).resolves.toEqual([disk]);
      await expect(alerts.delete(disk)).resolves.toBe(true);
      await expect(alerts.delete(disk)).resolves.toBe(false);
      await expect(alerts.getById(disk.id)).resolves.toBeNull();
      await expect(alerts.getById(ORG)).resolves.toBeNull();
    });

    it("keeps nothing of an empty list", async () => {
      await alerts.save([]);

      await expect(alerts.ofOrganisation(ORG)).resolves.toEqual([]);
    });
  },
);
