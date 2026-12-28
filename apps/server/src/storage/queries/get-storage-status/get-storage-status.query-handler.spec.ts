import type { EventBus, IEvent } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { StorageAlertRepository } from "~/storage/database/storage-alert.repository";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import type { StorageSnapshotRepositoryPort } from "~/storage/database/storage-snapshot.repository.port";
import type { StorageTables } from "~/storage/database/storage.tables";
import { StorageAlertChangedEvent } from "~/storage/domain/storage-alert/storage-alert-changed.event";
import { firstPolicy } from "~/storage/domain/storage-policy";
import { StorageAlertService } from "~/storage/storage-alert.service";

import { GetStorageStatusQuery } from "./get-storage-status.query";
import { GetStorageStatusQueryHandler } from "./get-storage-status.query-handler";
import type { GetStorageStatusResponseDto } from "./get-storage-status.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const TODAY = "2026-12-10";

let container: StartedPostgreSqlContainer;
let db: Kysely<StorageTables>;
let snapshots: StorageSnapshotRepositoryPort;
let policies: StoragePolicyRepositoryPort;
let blobs: InMemoryBlobStoreAdapter;
let clock: FakeClockAdapter;
let published: IEvent[];
let alerts: StorageAlertService;

function service(config = {}): StorageAlertService {
  return new StorageAlertService(
    new StorageAlertRepository(db),
    policies,
    snapshots,
    { organizationId: () => "org-1" } as AccountsService,
    new ClockService(clock),
    {
      publish: (event: IEvent) => published.push(event),
    } as unknown as EventBus,
    new CoreConfigService(config),
    new BlobStoreService(blobs),
  );
}

function limit(kind: "conversations" | "documents", maxBytes: number | null) {
  return policies.set({
    organizationId: "org-1",
    kind,
    limits: { keep: true, maxAgeDays: null, maxBytes },
    revision: 1,
    memberId: "member-1",
    at: NOW,
  });
}

function store({
  kind,
  bytes,
  day = TODAY,
}: {
  kind: "conversations" | "documents";
  bytes: number;
  day?: string;
}) {
  return snapshots.save({
    organizationId: "org-1",
    kind,
    bytes,
    count: 1,
    day,
  });
}

function read(detailed = true): Promise<GetStorageStatusResponseDto> {
  return new GetStorageStatusQueryHandler(alerts).execute(
    new GetStorageStatusQuery({ detailed }),
  );
}

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<StorageTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
  snapshots = new StorageSnapshotRepository(db);
  policies = new StoragePolicyRepository(db);
});

beforeEach(async () => {
  await db.deleteFrom("storage_alert").execute();
  await db.deleteFrom("storage_snapshot").execute();
  await db.deleteFrom("storage_policy").execute();
  blobs = new InMemoryBlobStoreAdapter();
  clock = new FakeClockAdapter(NOW);
  published = [];
  alerts = service();
  await policies.seed({
    organizationId: "org-1",
    policies: [firstPolicy("conversations", 100), firstPolicy("documents", 0)],
    at: NOW,
  });
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

const QUIET = { runningOut: false, since: null, detail: [] };

describe("GetStorageStatusQueryHandler", () => {
  it("says nothing runs out below 80% of every limit", async () => {
    await limit("conversations", 100);
    await store({ kind: "conversations", bytes: 79 });
    await store({ kind: "documents", bytes: 5000 });
    await alerts.refresh();

    await expect(read()).resolves.toEqual(QUIET);
    expect(published).toEqual([]);
  });

  it("opens the alert at 80%, and announces it once", async () => {
    await limit("conversations", 100);
    await store({ kind: "conversations", bytes: 40, day: "2026-11-30" });
    await store({ kind: "conversations", bytes: 80 });
    await alerts.refresh();
    await alerts.refresh();

    await expect(read()).resolves.toEqual({
      runningOut: true,
      since: NOW,
      detail: [
        {
          subject: "conversations",
          bytes: 80,
          limit: 100,
          percent: 80,
          perMonth: 120,
          fullInDays: 5,
          since: NOW,
        },
      ],
    });
    expect(published).toEqual([new StorageAlertChangedEvent("org-1")]);
  });

  it("tells a member only that something runs out", async () => {
    await limit("conversations", 100);
    await store({ kind: "conversations", bytes: 90 });
    await alerts.refresh();

    await expect(read(false)).resolves.toEqual({
      runningOut: true,
      since: NOW,
      detail: null,
    });
  });

  it("announces again when the share stored moved, under the same date", async () => {
    await limit("conversations", 100);
    await store({ kind: "conversations", bytes: 80 });
    await alerts.refresh();
    clock.set(new Date("2026-12-10T16:42:00.000Z"));
    await store({ kind: "conversations", bytes: 96 });
    await alerts.refresh();

    await expect(read()).resolves.toMatchObject({
      since: NOW,
      detail: [{ bytes: 96 }],
    });
    expect(published).toHaveLength(2);
  });

  it("closes once the limit is raised, then opens under a new date", async () => {
    await limit("conversations", 100);
    await store({ kind: "conversations", bytes: 90 });
    await alerts.refresh();
    await store({ kind: "conversations", bytes: 20 });
    await alerts.refresh();

    await expect(read()).resolves.toEqual(QUIET);
    expect(published).toHaveLength(2);

    const later = new Date("2026-12-10T18:42:00.000Z");
    clock.set(later);
    await store({ kind: "conversations", bytes: 85 });
    await alerts.refresh();
    await expect(read()).resolves.toMatchObject({ since: later });
  });

  it("says since when the latest of several alerts is open", async () => {
    await limit("documents", 100);
    await store({ kind: "documents", bytes: 90 });
    await alerts.refresh();
    const later = new Date("2026-12-10T18:42:00.000Z");
    clock.set(later);
    blobs.limitTo({ total: 1000, free: 150 });
    await alerts.refresh();

    await expect(read()).resolves.toMatchObject({
      since: later,
      detail: [
        { subject: "documents", since: NOW },
        { subject: "disk", since: later },
      ],
    });
  });

  it("watches the disk of the server, unless the operator turned it off", async () => {
    blobs.limitTo({ total: 1000, free: 150 });
    await store({ kind: "documents", bytes: 5 });
    await alerts.refresh();

    await expect(read()).resolves.toMatchObject({
      runningOut: true,
      detail: [{ subject: "disk", bytes: 850, limit: 1000 }],
    });

    await service({ VERDIKT_DISK_ALERT: "off" }).refresh();
    await expect(read()).resolves.toEqual(QUIET);
  });
});
