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
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { StorageHoldRepository } from "~/storage/database/storage-hold.repository";
import type { StorageTables } from "~/storage/database/storage.tables";

import { StorageHoldService } from "./storage-hold.service";

const DAY_MS = 86_400_000;

const NOW = new Date("2026-12-10T15:42:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<StorageTables>;
let blobs: InMemoryBlobStoreAdapter;
let clock: FakeClockAdapter;
const warn = vi.fn();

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
});

beforeEach(async () => {
  vi.clearAllMocks();
  await db.deleteFrom("storage_hold").execute();
  blobs = new InMemoryBlobStoreAdapter();
  clock = new FakeClockAdapter(NOW);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function hold(): StorageHoldService {
  return new StorageHoldService(
    new StorageHoldRepository(db),
    new BlobStoreService(blobs),
    { organizationId: () => "org-1" } as AccountsService,
    new ClockService(clock),
    { warn },
  );
}

function later(days: number): Date {
  return new Date(NOW.getTime() + days * DAY_MS);
}

async function restoreTo(mark: string): Promise<void> {
  await db.updateTable("storage_hold").set({ mark }).execute();
}

describe("StorageHoldService", () => {
  it("holds nothing on a server that starts for the first time, nor at its next starts", async () => {
    await hold().start();
    await hold().start();

    await expect(hold().heldUntil()).resolves.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("deletes nothing for seven days once its database is older than its blobs", async () => {
    await hold().start();
    await hold().mark();
    await hold().mark();
    await restoreTo("1");

    await hold().start();

    await expect(hold().heldUntil()).resolves.toEqual(later(7));
    clock.set(later(7));
    await expect(hold().heldUntil()).resolves.toBeNull();
  });

  it("holds for a restore although another server writes a mark while it reads them", async () => {
    await hold().start();
    await hold().mark();
    await hold().mark();
    await hold().mark();
    await restoreTo("1");
    const read = blobs.has.bind(blobs);
    vi.spyOn(blobs, "has").mockImplementationOnce(async (key) => {
      await new StorageHoldRepository(db).nextMark("org-1");
      return read(key);
    });

    await hold().start();

    await expect(hold().heldUntil()).resolves.toEqual(later(7));
  });

  it("holds nothing when the mark it finds ahead is the one another server just wrote", async () => {
    await hold().start();
    const read = blobs.has.bind(blobs);
    vi.spyOn(blobs, "has").mockImplementationOnce(async (key) => {
      await hold().mark();
      return read(key);
    });

    await hold().start();

    await expect(hold().heldUntil()).resolves.toBeNull();
  });

  it("holds once for one restore, however many times the server starts after", async () => {
    await hold().start();
    await hold().mark();
    await restoreTo("1");
    await hold().start();

    clock.set(later(2));
    await hold().start();

    await expect(hold().heldUntil()).resolves.toEqual(later(7));
  });

  it("holds again for another restore", async () => {
    await hold().start();
    await hold().mark();
    await restoreTo("1");
    await hold().start();
    clock.set(later(3));
    await hold().mark();
    await restoreTo("2");

    await hold().start();

    await expect(hold().heldUntil()).resolves.toEqual(later(10));
  });

  it("holds when a device had seen more than it holds, once a month at most", async () => {
    await expect(hold().noteRestore()).resolves.toBe(true);
    await expect(hold().noteRestore()).resolves.toBe(false);
    clock.set(later(20));
    await expect(hold().noteRestore()).resolves.toBe(false);
    await expect(hold().heldUntil()).resolves.toBeNull();

    clock.set(later(31));
    await expect(hold().noteRestore()).resolves.toBe(true);
  });

  it("leaves one mark a day", async () => {
    const service = hold();
    await service.start();
    await service.markToday();
    await service.markToday();
    expect(blobs.keys()).toHaveLength(1);

    clock.set(later(1));
    await service.markToday();
    expect(blobs.keys()).toHaveLength(2);
  });

  it("starts even when its marks cannot be read or written", async () => {
    vi.spyOn(blobs, "has").mockRejectedValue(new Error("no store"));
    vi.spyOn(blobs, "put").mockRejectedValue(new Error("no store"));

    await expect(hold().start()).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledOnce();
  });

  it("holds its deletions until its marks can be read, then for the restore they show", async () => {
    await hold().start();
    await hold().mark();
    await hold().mark();
    await restoreTo("1");
    const has = vi.spyOn(blobs, "has").mockRejectedValue(new Error("no store"));
    const service = hold();
    await service.start();
    service.noteApp();
    await expect(service.isHeld()).resolves.toBe(true);
    await expect(service.heldUntil()).resolves.toBeNull();

    has.mockRestore();
    await expect(service.isHeld()).resolves.toBe(true);
    await expect(service.heldUntil()).resolves.toEqual(later(7));
  });

  it("holds nothing once its marks were read, show no restore and an app was seen", async () => {
    const service = hold();
    service.noteApp();
    await expect(service.isHeld()).resolves.toBe(false);
  });

  it("holds its deletions until an app was seen, which could tell of a restore", async () => {
    const service = hold();
    await service.start();
    await expect(service.isHeld()).resolves.toBe(true);
    await expect(service.heldUntil()).resolves.toBeNull();

    service.noteApp();
    await expect(service.isHeld()).resolves.toBe(false);
  });

  it("tries a mark that could not be written again under the same number", async () => {
    const service = hold();
    await service.start();
    const put = vi.spyOn(blobs, "put").mockRejectedValue(new Error("full"));
    await service.mark();
    await service.mark();
    await service.mark();
    await service.mark();
    put.mockRestore();
    await service.mark();

    expect(blobs.keys()).toEqual([
      "restore-marks/org-1/1",
      "restore-marks/org-1/2",
    ]);
  });
});
