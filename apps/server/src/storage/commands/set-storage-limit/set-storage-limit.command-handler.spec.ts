import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { StorageLimitRepository } from "~/storage/database/storage-limit.repository";
import type { StorageLimitRepositoryPort } from "~/storage/database/storage-limit.repository.port";
import type { StorageTables } from "~/storage/database/storage.tables";
import { StorageLimitChangedEvent } from "~/storage/domain/storage-limit-changed.event";
import {
  NO_STORAGE_LIMIT,
  type StoredTotal,
} from "~/storage/domain/storage-limit/storage-limit";
import { StoragePolicyChangedException } from "~/storage/domain/storage.exceptions";
import { PreviewStorageLimitQuery } from "~/storage/queries/preview-storage-limit/preview-storage-limit.query";
import { PreviewStorageLimitQueryHandler } from "~/storage/queries/preview-storage-limit/preview-storage-limit.query-handler";

import { SetStorageLimitCommand } from "./set-storage-limit.command";
import { SetStorageLimitCommandHandler } from "./set-storage-limit.command-handler";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const IN_A_WEEK = new Date("2026-12-17T15:42:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<StorageTables>;
let limits: StorageLimitRepositoryPort;
let stored: StoredTotal;
const publish = vi.fn();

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
  limits = new StorageLimitRepository(db);
});

beforeEach(async () => {
  vi.clearAllMocks();
  stored = { total: 0, deletable: [] };
  await db.deleteFrom("storage_limit").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function set(maxBytes: number | null, revision: number) {
  return new SetStorageLimitCommandHandler(
    limits,
    { stored: () => Promise.resolve(stored) },
    { organizationId: () => "org-1" } as AccountsService,
    new ClockService(new FakeClockAdapter(NOW)),
    { publish },
  ).execute(
    new SetStorageLimitCommand({ memberId: "member-1", maxBytes, revision }),
  );
}

function preview(maxBytes: number | null, heldUntil: Date | null = null) {
  return new PreviewStorageLimitQueryHandler(
    {
      limit: () => limits.find("org-1"),
      stored: () => Promise.resolve(stored),
    },
    { heldUntil: () => Promise.resolve(heldUntil) },
    new ClockService(new FakeClockAdapter(NOW)),
  ).execute(new PreviewStorageLimitQuery({ maxBytes }));
}

describe("SetStorageLimitCommandHandler", () => {
  it("makes a first limit wait seven days", async () => {
    await expect(set(100, 0)).resolves.toEqual({
      revision: 1,
      effectiveAt: IN_A_WEEK,
    });

    await expect(limits.find("org-1")).resolves.toEqual({
      maxBytes: null,
      revision: 1,
      pending: { maxBytes: 100, effectiveAt: IN_A_WEEK },
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      new StorageLimitChangedEvent(),
    );
  });

  it("applies a higher limit at once, which undoes a lower one that waits", async () => {
    await set(100, 0);
    await limits.applyDue("org-1", IN_A_WEEK);
    await set(50, 1);
    await expect(limits.find("org-1")).resolves.toMatchObject({
      maxBytes: 100,
      pending: { maxBytes: 50 },
    });

    await expect(set(100, 2)).resolves.toEqual({
      revision: 3,
      effectiveAt: null,
    });

    await expect(limits.find("org-1")).resolves.toEqual({
      maxBytes: 100,
      revision: 3,
      pending: null,
    });
  });

  it("makes a higher limit wait when it deletes what the lower one could not", async () => {
    await set(20, 0);
    await limits.applyDue("org-1", IN_A_WEEK);
    stored = { total: 60, deletable: [{ kind: "documents", bytes: 30 }] };

    await expect(preview(40)).resolves.toEqual({
      bytes: 20,
      effectiveAt: IN_A_WEEK,
    });
    await expect(set(40, 1)).resolves.toMatchObject({
      effectiveAt: IN_A_WEEK,
    });

    await expect(limits.find("org-1")).resolves.toMatchObject({
      maxBytes: 20,
      pending: { maxBytes: 40 },
    });
    await expect(set(20, 2)).resolves.toMatchObject({ effectiveAt: null });
  });

  it("says, before a limit is set, what it deletes and from when", async () => {
    stored = { total: 60, deletable: [{ kind: "documents", bytes: 30 }] };

    await expect(preview(50)).resolves.toEqual({
      bytes: 10,
      effectiveAt: IN_A_WEEK,
    });
    await expect(preview(null)).resolves.toEqual({
      bytes: 0,
      effectiveAt: null,
    });
    const heldUntil = new Date("2026-12-20T00:00:00.000Z");
    await expect(preview(50, heldUntil)).resolves.toMatchObject({
      effectiveAt: heldUntil,
    });
    await expect(limits.find("org-1")).resolves.toEqual(NO_STORAGE_LIMIT);
  });

  it("refuses a limit set over one that changed since", async () => {
    await set(100, 0);

    await expect(set(200, 0)).rejects.toThrow(StoragePolicyChangedException);

    await expect(limits.find("org-1")).resolves.toMatchObject({ revision: 1 });
  });

  it("refuses the second of two limits set at once", async () => {
    const results = await Promise.allSettled([set(100, 0), set(200, 0)]);

    expect(results.map(({ status }) => status).toSorted()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  it("is no limit at all until one is set", async () => {
    await expect(limits.find("org-1")).resolves.toEqual(NO_STORAGE_LIMIT);
  });
});
