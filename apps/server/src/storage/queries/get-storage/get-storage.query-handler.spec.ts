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
import {
  NO_STORAGE_LIMIT,
  type StorageLimit,
} from "~/storage/domain/storage-limit/storage-limit";
import { firstPolicy, limitsOf } from "~/storage/domain/storage-policy";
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
let limit: StorageLimit;
let heldUntil: Date | null;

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
  limit = NO_STORAGE_LIMIT;
  heldUntil = null;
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
  kind: "conversations" | "documents" | "costs";
  bytes: number;
  heldBytes?: number;
  organizationId?: string;
}): Promise<void> {
  return snapshots.save({
    organizationId: "org-1",
    count: 2,
    heldBytes: null,
    ...snapshot,
  });
}

function read(period: InsightsPeriod = "30d"): Promise<GetStorageResponseDto> {
  return new GetStorageQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    { organizationId: () => "org-1" } as AccountsService,
    policies,
    snapshots,
    new BlobStoreService(blobs),
    {
      limit: () => Promise.resolve(limit),
      bytesPast: () => Promise.resolve(20),
    },
    { heldUntil: () => Promise.resolve(heldUntil) },
  ).execute(new GetStorageQuery({ period }));
}

const UNLIMITED = {
  keep: true,
  maxAgeDays: null,
  maxBytes: null,
  revision: 1,
  afterArchiveDays: null,
  whenFull: "delete",
};

const UNSET = {
  bytes: 0,
  count: 0,
  heldBytes: null,
  percent: null,
  runningOut: false,
  policy: UNLIMITED,
  canStop: true,
  pending: null,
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
          ...UNSET,
          kind: "conversations",
          percent: 0,
          policy: { ...UNLIMITED, maxBytes: 20_000_000_000 },
        },
        { ...UNSET, kind: "documents" },
        { ...UNSET, kind: "comments", canStop: false },
        { ...UNSET, kind: "frictions" },
        { ...UNSET, kind: "skill-uses" },
        { ...UNSET, kind: "load" },
        { ...UNSET, kind: "replaced-documents", canStop: false },
      ],
      fixedKinds: [
        { kind: "costs", bytes: 0, count: 0 },
        { kind: "tasks", bytes: 0, count: 0 },
        { kind: "automations", bytes: 0, count: 0 },
        { kind: "members", bytes: 0, count: 0 },
      ],
      limit: {
        maxBytes: null,
        percent: null,
        runningOut: false,
        revision: 0,
        pending: null,
      },
      heldUntil: null,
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

  it("shows the policy someone asked while it waits, what it will delete and what it replaces", async () => {
    const effectiveAt = new Date("2026-12-17T15:42:00.000Z");
    const current = firstPolicy("conversations", 20_000_000_000);
    const asked = { ...limitsOf(current), maxAgeDays: 90, maxBytes: 100 };
    await policies.postpone({
      organizationId: "org-1",
      kind: "conversations",
      revision: 1,
      memberId: "member-1",
      pending: { limits: asked, effectiveAt, bytes: 60, count: 3 },
    });
    await save({
      day: "2026-12-10",
      kind: "conversations",
      bytes: 90,
      heldBytes: 30,
    });

    const shown = {
      kind: "conversations",
      heldBytes: 30,
      percent: 90,
      runningOut: true,
      policy: { ...asked, revision: 2 },
    };
    const pending = { bytes: 60, count: 3, replaces: limitsOf(current) };
    expect((await read()).kinds[0]).toMatchObject({
      ...shown,
      pending: { ...pending, effectiveAt },
    });

    heldUntil = new Date("2026-12-20T00:00:00.000Z");
    expect((await read()).kinds[0]).toMatchObject({
      ...shown,
      pending: { ...pending, effectiveAt: heldUntil },
    });
  });

  it("counts what no policy deletes in the total, against the limit of the organization", async () => {
    const effectiveAt = new Date("2026-12-17T15:42:00.000Z");
    limit = {
      maxBytes: 500,
      revision: 4,
      pending: { maxBytes: 100, effectiveAt },
    };
    await save({ day: "2026-12-10", kind: "documents", bytes: 50 });
    await save({ day: "2026-12-10", kind: "costs", bytes: 40 });

    const { total, fixedKinds, limit: shown } = await read();

    expect(total).toBe(90);
    expect(fixedKinds[0]).toEqual({ kind: "costs", bytes: 40, count: 2 });
    expect(shown).toEqual({
      maxBytes: 100,
      percent: 90,
      runningOut: true,
      revision: 4,
      pending: { effectiveAt, bytes: 20, replaces: 500 },
    });
  });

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
