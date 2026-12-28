import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import type { StorageSnapshotRepositoryPort } from "~/storage/database/storage-snapshot.repository.port";
import type { StorageTables } from "~/storage/database/storage.tables";
import { firstPolicy } from "~/storage/domain/storage-policy";
import { STORED_KINDS } from "~/storage/domain/stored-kind";

import { GetStorageQuery } from "./get-storage.query";
import { GetStorageQueryHandler } from "./get-storage.query-handler";
import type { GetStorageResponseDto } from "./get-storage.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<StorageTables>;
let snapshots: StorageSnapshotRepositoryPort;
let policies: StoragePolicyRepositoryPort;
let blobs: InMemoryBlobStoreAdapter;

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
  await db.deleteFrom("storage_snapshot").execute();
  await db.deleteFrom("storage_policy").execute();
  blobs = new InMemoryBlobStoreAdapter();
  await seed(20_000_000_000);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function seed(conversationsMaxBytes: number): Promise<void> {
  return policies.seed({
    organizationId: "org-1",
    policies: STORED_KINDS.map((kind) =>
      firstPolicy(kind, conversationsMaxBytes),
    ),
    at: NOW,
  });
}

function save(snapshot: {
  day: string;
  kind: "conversations" | "documents";
  bytes: number;
  organizationId?: string;
}): Promise<void> {
  return snapshots.save({ organizationId: "org-1", count: 2, ...snapshot });
}

function read(period: InsightsPeriod = "30d"): Promise<GetStorageResponseDto> {
  return new GetStorageQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    { organizationId: () => "org-1" } as AccountsService,
    policies,
    snapshots,
    new BlobStoreService(blobs),
  ).execute(new GetStorageQuery({ period }));
}

const UNLIMITED = {
  keep: true,
  maxAgeDays: null,
  maxBytes: null,
  revision: 1,
  confirmed: false,
};

describe("GetStorageQueryHandler", () => {
  it("shows every kind at zero until something is measured", async () => {
    await expect(read()).resolves.toEqual({
      total: 0,
      disk: null,
      perMonth: null,
      curve: [],
      kinds: [
        {
          kind: "conversations",
          bytes: 0,
          count: 0,
          percent: 0,
          runningOut: false,
          policy: { ...UNLIMITED, maxBytes: 20_000_000_000 },
        },
        {
          kind: "documents",
          bytes: 0,
          count: 0,
          percent: null,
          runningOut: false,
          policy: UNLIMITED,
        },
        {
          kind: "comments",
          bytes: 0,
          count: 0,
          percent: null,
          runningOut: false,
          policy: UNLIMITED,
        },
        {
          kind: "frictions",
          bytes: 0,
          count: 0,
          percent: null,
          runningOut: false,
          policy: UNLIMITED,
        },
        {
          kind: "skill-uses",
          bytes: 0,
          count: 0,
          percent: null,
          runningOut: false,
          policy: UNLIMITED,
        },
        {
          kind: "load",
          bytes: 0,
          count: 0,
          percent: null,
          runningOut: false,
          policy: UNLIMITED,
        },
      ],
    });
  });

  it("keeps the policies it seeded first, whatever the cap of the operator becomes", async () => {
    await seed(0);

    const { kinds } = await read();

    expect(kinds[0]?.policy).toEqual({
      ...UNLIMITED,
      maxBytes: 20_000_000_000,
    });
  });

  it("adds up the kinds day by day, the last measure of a day standing for it", async () => {
    blobs.limitTo({ total: 200, free: 150 });
    await save({ day: "2026-12-09", kind: "conversations", bytes: 100 });
    await save({ day: "2026-12-10", kind: "conversations", bytes: 1 });
    await save({
      day: "2026-12-10",
      kind: "conversations",
      bytes: 5_000_000_000,
    });
    await save({ day: "2026-12-10", kind: "documents", bytes: 20 });

    await expect(read()).resolves.toMatchObject({
      total: 5_000_000_020,
      disk: { total: 200, free: 150 },
      perMonth: 149_999_997_600,
      curve: [
        { day: "2026-12-09", bytes: 100 },
        { day: "2026-12-10", bytes: 5_000_000_020 },
      ],
      kinds: [
        { kind: "conversations", bytes: 5_000_000_000, count: 2 },
        { kind: "documents", bytes: 20 },
        { bytes: 0 },
        { bytes: 0 },
        { bytes: 0 },
        { bytes: 0 },
      ],
    });
  });

  it.each([
    { bytes: 79, keep: true, percent: 79, runningOut: false },
    { bytes: 80, keep: true, percent: 80, runningOut: true },
    { bytes: 80, keep: false, percent: null, runningOut: false },
  ])(
    "says how full a kind is, when it keeps that kind: $bytes, kept $keep",
    async ({ bytes, keep, percent, runningOut }) => {
      await db.deleteFrom("storage_policy").execute();
      await policies.seed({
        organizationId: "org-1",
        policies: [{ ...firstPolicy("conversations", 0), keep, maxBytes: 100 }],
        at: NOW,
      });
      await save({ day: "2026-12-10", kind: "conversations", bytes });

      const { kinds } = await read();

      expect(kinds[0]).toMatchObject({ bytes, percent, runningOut });
    },
  );

  it("draws the days of the period, and estimates a month from the last thirty days", async () => {
    await save({ day: "2026-11-11", kind: "documents", bytes: 100 });
    await save({ day: "2026-12-03", kind: "documents", bytes: 320 });
    await save({ day: "2026-12-04", kind: "documents", bytes: 330 });

    await expect(read("7d")).resolves.toMatchObject({
      total: 330,
      perMonth: 300,
      curve: [{ day: "2026-12-04", bytes: 330 }],
    });
    expect((await read("90d")).curve).toHaveLength(3);
  });

  it("does not read what another organization keeps", async () => {
    await save({
      organizationId: "org-2",
      day: "2026-12-10",
      kind: "documents",
      bytes: 100,
    });

    await expect(read()).resolves.toMatchObject({ total: 0, curve: [] });
  });
});
