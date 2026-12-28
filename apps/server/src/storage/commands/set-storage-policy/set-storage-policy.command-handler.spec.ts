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
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import type { StorageTables } from "~/storage/database/storage.tables";
import {
  firstPolicy,
  type StorageLimits,
} from "~/storage/domain/storage-policy";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import {
  StorageConfirmationNeededException,
  StoragePolicyChangedException,
} from "~/storage/domain/storage.exceptions";
import { STORED_KINDS, type StoredSize } from "~/storage/domain/stored-kind";
import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import { PreviewStoragePolicyQueryHandler } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query-handler";
import type { StorageTickService } from "~/storage/storage-tick.service";
import { StorageService } from "~/storage/storage.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

import {
  SetStoragePolicyCommand,
  type SetStoragePolicyProps,
} from "./set-storage-policy.command";
import { SetStoragePolicyCommandHandler } from "./set-storage-policy.command-handler";

const NOW = new Date("2026-12-10T15:42:00.000Z");

const NINETY_DAYS: StorageLimits = {
  keep: true,
  maxAgeDays: 90,
  maxBytes: 40_000_000_000,
};

const accounts = {
  organizationId: () => "org-1",
  findOrganizationId: () => Promise.resolve("org-1"),
} as unknown as AccountsService;

let container: StartedPostgreSqlContainer;
let db: Kysely<StorageTables>;
let policies: StoragePolicyRepositoryPort;
let leaving: StoredSize;
const prune = vi.fn(() => Promise.resolve());
const preview = vi.fn<(limits: StorageLimits) => Promise<StoredSize>>(() =>
  Promise.resolve(leaving),
);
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
  policies = new StoragePolicyRepository(db);
});

beforeEach(async () => {
  vi.clearAllMocks();
  leaving = { bytes: 17_300_000_000, count: 12 };
  await db.deleteFrom("storage_policy").execute();
  await policies.seed({
    organizationId: "org-1",
    policies: STORED_KINDS.map((kind) => firstPolicy(kind, 20_000_000_000)),
    at: NOW,
  });
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function registry(): StoredKindsService {
  const kinds = new StoredKindsService();
  kinds.register({
    name: "conversations",
    measure: () => Promise.resolve({ bytes: 0, count: 0 }),
    preview,
    prune,
  });
  return kinds;
}

function storage(
  asked: AccountsService = accounts,
  stored: Kysely<StorageTables> = db,
): StorageService {
  return new StorageService(
    registry(),
    {} as StorageTickService,
    new StoragePolicyRepository(stored),
    new StorageSnapshotRepository(stored),
    asked,
    new CoreConfigService({ VERDIKT_CONVERSATIONS_MAX_GB: 0 }),
    new ClockService(new FakeClockAdapter(NOW)),
    new BlobStoreService(new InMemoryBlobStoreAdapter()),
  );
}

function set(
  overrides: Partial<SetStoragePolicyProps> = {},
  repository = policies,
): Promise<{ revision: number }> {
  return new SetStoragePolicyCommandHandler(
    repository,
    registry(),
    accounts,
    new ClockService(new FakeClockAdapter(NOW)),
    { publish },
  ).execute(
    new SetStoragePolicyCommand({
      memberId: "member-alex",
      kind: "conversations",
      limits: NINETY_DAYS,
      confirmed: false,
      revision: 1,
      ...overrides,
    }),
  );
}

describe("SetStoragePolicyCommandHandler", () => {
  it("applies a policy that removes nothing without asking", async () => {
    leaving = { bytes: 0, count: 0 };

    await expect(set()).resolves.toEqual({ revision: 2 });

    await expect(policies.find("org-1", "conversations")).resolves.toEqual({
      ...NINETY_DAYS,
      kind: "conversations",
      revision: 2,
      confirmed: true,
    });
    expect(preview).toHaveBeenCalledWith(NINETY_DAYS);
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      new StoragePolicyChangedEvent("conversations"),
    );
  });

  it("refuses a policy that deletes until it is confirmed, changing nothing", async () => {
    await expect(set()).rejects.toThrow(StorageConfirmationNeededException);

    await expect(policies.find("org-1", "conversations")).resolves.toEqual(
      firstPolicy("conversations", 20_000_000_000),
    );
    expect(publish).not.toHaveBeenCalled();
    expect(prune).not.toHaveBeenCalled();
  });

  it("applies a confirmed policy that deletes, under the member who set it, and leaves the deleting to the event", async () => {
    await expect(set({ confirmed: true })).resolves.toEqual({ revision: 2 });

    await expect(
      db
        .selectFrom("storage_policy")
        .select(["kind", "updated_by", "updated_at"])
        .where("updated_by", "is not", null)
        .execute(),
    ).resolves.toEqual([
      { kind: "conversations", updated_by: "member-alex", updated_at: NOW },
    ]);
    expect(prune).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledOnce();
  });

  it("refuses a policy confirmed over one that changed since, changing nothing", async () => {
    await set({ confirmed: true });

    await expect(
      set({ confirmed: true, limits: { ...NINETY_DAYS, keep: false } }),
    ).rejects.toThrow(StoragePolicyChangedException);

    await expect(
      policies.find("org-1", "conversations"),
    ).resolves.toMatchObject({ keep: true, revision: 2 });
    expect(publish).toHaveBeenCalledOnce();
  });

  it("refuses the second of two policies set at once", async () => {
    const results = await Promise.allSettled([
      set({ confirmed: true }),
      set({ confirmed: true }),
    ]);

    expect(results.map(({ status }) => status).toSorted()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  it("refuses a policy that changed between its reading and its writing", async () => {
    const late = new StoragePolicyRepository(db);
    vi.spyOn(late, "set").mockResolvedValue(false);

    await expect(set({ confirmed: true }, late)).rejects.toThrow(
      StoragePolicyChangedException,
    );
    expect(publish).not.toHaveBeenCalled();
  });

  it("refuses a policy the server has not seeded yet", async () => {
    await db.deleteFrom("storage_policy").execute();

    await expect(set({ confirmed: true })).rejects.toThrow(
      StoragePolicyChangedException,
    );
  });
});

describe("PreviewStoragePolicyQueryHandler", () => {
  it("announces what the policy removes, with the revision it is read at, deleting nothing", async () => {
    await expect(
      new PreviewStoragePolicyQueryHandler(storage(), registry()).execute(
        new PreviewStoragePolicyQuery({
          kind: "conversations",
          limits: NINETY_DAYS,
        }),
      ),
    ).resolves.toEqual({ ...leaving, revision: 1 });
    expect(prune).not.toHaveBeenCalled();
  });
});

describe("StorageService", () => {
  const starting = {
    findOrganizationId: () => Promise.resolve("org-1"),
  } as unknown as AccountsService;

  it("keeps a kind by the policy an administrator set, even while the server starts", async () => {
    await expect(storage(starting).keeps("conversations")).resolves.toBe(true);

    await set({ confirmed: true, limits: { ...NINETY_DAYS, keep: false } });

    await expect(storage(starting).keeps("conversations")).resolves.toBe(false);
  });

  it("keeps a kind by the operator's first choice while no policy is stored", async () => {
    await db.deleteFrom("storage_policy").execute();

    await expect(storage().keeps("conversations")).resolves.toBe(false);
    await expect(storage().keeps("frictions")).resolves.toBe(true);
  });

  it("keeps a kind by the operator's first choice until the server has its tables and its organization", async () => {
    const notMigrated = new Kysely<StorageTables>({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString: container.getConnectionUri(),
          options: "-c search_path=not_migrated",
        }),
      }),
    });
    onTestFinished(() => notMigrated.destroy());
    const unborn = {
      findOrganizationId: () => Promise.resolve(null),
    } as unknown as AccountsService;

    await expect(
      storage(accounts, notMigrated).keeps("frictions"),
    ).resolves.toBe(true);
    await expect(storage(unborn).keeps("conversations")).resolves.toBe(false);
  });
});
