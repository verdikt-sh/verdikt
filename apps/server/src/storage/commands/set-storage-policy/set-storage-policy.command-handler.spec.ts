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
import { UndoStoragePolicyCommand } from "~/storage/commands/undo-storage-policy/undo-storage-policy.command";
import { UndoStoragePolicyCommandHandler } from "~/storage/commands/undo-storage-policy/undo-storage-policy.command-handler";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import type { StorageTables } from "~/storage/database/storage.tables";
import type { PruneLimits } from "~/storage/domain/row-prune";
import {
  type AskedLimitsInput,
  firstPolicy,
  limitsOf,
} from "~/storage/domain/storage-policy";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import {
  StorageConfirmationNeededException,
  StorageNothingPendingException,
  StoragePolicyChangedException,
  StorageStopRefusedException,
} from "~/storage/domain/storage.exceptions";
import {
  type MeasuredSize,
  STORED_KINDS,
  type StoredSize,
} from "~/storage/domain/stored-kind";
import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import { PreviewStoragePolicyQueryHandler } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query-handler";
import { StoredKindsService } from "~/storage/stored-kinds.service";

import {
  SetStoragePolicyCommand,
  type SetStoragePolicyProps,
} from "./set-storage-policy.command";
import { SetStoragePolicyCommandHandler } from "./set-storage-policy.command-handler";
import type { SetStoragePolicyResponseDto } from "./set-storage-policy.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");

const IN_A_WEEK = new Date("2026-12-17T15:42:00.000Z");

const NINETY_DAYS: AskedLimitsInput = {
  keep: true,
  maxAgeDays: 90,
  maxBytes: 40_000_000_000,
};

const PRUNED: PruneLimits = {
  keep: true,
  maxAgeDays: 90,
  maxBytes: 40_000_000_000,
  archivedBefore: null,
  grant: null,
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
const preview = vi.fn<
  (limits: PruneLimits) => Promise<StoredSize | MeasuredSize>
>(() => Promise.resolve(leaving));
const publish = vi.fn();
const takesFromOthers = vi.fn(() => Promise.resolve(false));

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
    shares: () => Promise.resolve([]),
    preview,
    prune,
  });
  return kinds;
}

function conversations() {
  return policies.find("org-1", "conversations");
}

function set(
  overrides: Partial<SetStoragePolicyProps> = {},
  repository = policies,
): Promise<SetStoragePolicyResponseDto> {
  return new SetStoragePolicyCommandHandler(
    repository,
    registry(),
    { takesFromOthers },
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
  it("applies at once a looser policy, that deletes nothing", async () => {
    leaving = { bytes: 0, count: 0 };
    const looser = { ...NINETY_DAYS, maxAgeDays: null };

    await expect(set({ limits: looser })).resolves.toEqual({
      revision: 2,
      effectiveAt: null,
    });

    await expect(conversations()).resolves.toEqual({
      ...looser,
      kind: "conversations",
      afterArchiveDays: null,
      whenFull: "delete",
      revision: 2,
      confirmed: true,
      pending: null,
    });
    expect(preview).toHaveBeenCalledWith({ ...PRUNED, maxAgeDays: null });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      new StoragePolicyChangedEvent("conversations"),
    );
  });

  it("refuses a policy that deletes until it is confirmed, changing nothing", async () => {
    await expect(set()).rejects.toThrow(StorageConfirmationNeededException);

    await expect(conversations()).resolves.toEqual(
      firstPolicy("conversations", 20_000_000_000),
    );
    expect(publish).not.toHaveBeenCalled();
    expect(prune).not.toHaveBeenCalled();
  });

  it("makes a confirmed policy that deletes wait seven days, the one in place still ruling", async () => {
    await expect(set({ confirmed: true })).resolves.toEqual({
      revision: 2,
      effectiveAt: IN_A_WEEK,
    });

    const first = firstPolicy("conversations", 20_000_000_000);
    const pending = {
      ...leaving,
      limits: { ...limitsOf(first), ...NINETY_DAYS },
      effectiveAt: IN_A_WEEK,
    };
    await expect(conversations()).resolves.toEqual({
      ...first,
      revision: 2,
      pending,
    });
    expect(prune).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledOnce();
  });

  it("makes a stricter policy wait even when nothing leaves today", async () => {
    leaving = { bytes: 0, count: 0 };

    await expect(set()).resolves.toMatchObject({ effectiveAt: IN_A_WEEK });
  });

  it("makes a kind that stops wait when the total limit then takes more from the others", async () => {
    leaving = { bytes: 0, count: 0 };
    takesFromOthers.mockResolvedValueOnce(true);
    const stopping = {
      ...NINETY_DAYS,
      maxAgeDays: null,
      whenFull: "stop",
    } as const;

    await expect(set({ limits: stopping })).resolves.toMatchObject({
      effectiveAt: IN_A_WEEK,
    });
    expect(takesFromOthers).toHaveBeenCalledWith({
      kind: "conversations",
      limits: { ...stopping, afterArchiveDays: null },
    });
  });

  it("applies what waited once its time came, under the member who asked it", async () => {
    await set({ confirmed: true });
    const due = { organizationId: "org-1", kind: "conversations" } as const;

    await policies.applyDue({
      ...due,
      at: new Date(IN_A_WEEK.getTime() - 1),
    });
    await expect(conversations()).resolves.toMatchObject({
      confirmed: false,
      maxAgeDays: null,
    });

    await policies.applyDue({ ...due, at: IN_A_WEEK });
    await expect(conversations()).resolves.toMatchObject({
      ...NINETY_DAYS,
      confirmed: true,
      pending: null,
      revision: 2,
    });
    await expect(
      db
        .selectFrom("storage_policy")
        .select(["kind", "updated_by", "updated_at"])
        .where("updated_by", "is not", null)
        .execute(),
    ).resolves.toEqual([
      {
        kind: "conversations",
        updated_by: "member-alex",
        updated_at: IN_A_WEEK,
      },
    ]);
  });

  it("starts the wait over when a stricter policy replaces one that waits", async () => {
    await set({ confirmed: true });
    await set({
      confirmed: true,
      revision: 2,
      limits: { ...NINETY_DAYS, maxAgeDays: 30 },
    });

    await expect(conversations()).resolves.toMatchObject({
      revision: 3,
      maxAgeDays: null,
      pending: { limits: { maxAgeDays: 30 }, effectiveAt: IN_A_WEEK },
    });
  });

  it("keeps what an app that does not know it left out", async () => {
    leaving = { bytes: 0, count: 0 };
    await set({
      confirmed: true,
      limits: { ...NINETY_DAYS, afterArchiveDays: 60, whenFull: "stop" },
    });

    await set({ confirmed: true, revision: 2 });

    await expect(conversations()).resolves.toMatchObject({
      pending: { limits: { afterArchiveDays: 60, whenFull: "stop" } },
    });
    expect(preview).toHaveBeenLastCalledWith({
      ...PRUNED,
      maxBytes: null,
      archivedBefore: new Date("2026-10-11T15:42:00.000Z"),
    });
  });

  it.each(["comments", "replaced-documents"] as const)(
    "refuses that %s stop when they are full, changing nothing",
    async (kind) => {
      await expect(
        set({
          kind,
          confirmed: true,
          limits: {
            keep: true,
            maxAgeDays: null,
            maxBytes: 10,
            whenFull: "stop",
          },
        }),
      ).rejects.toThrow(StorageStopRefusedException);

      await expect(policies.find("org-1", kind)).resolves.toEqual(
        firstPolicy(kind, 0),
      );
      expect(publish).not.toHaveBeenCalled();
    },
  );

  it("no longer waits for a policy an older server changed in the meantime", async () => {
    await set({ confirmed: true });
    await db
      .updateTable("storage_policy")
      .set({ revision: 3 })
      .where("kind", "=", "conversations")
      .execute();

    await expect(conversations()).resolves.toMatchObject({ pending: null });
    await expect(
      policies.applyDue({
        organizationId: "org-1",
        kind: "conversations",
        at: IN_A_WEEK,
      }),
    ).resolves.toBe(false);
    await expect(conversations()).resolves.toMatchObject({ maxAgeDays: null });
  });

  it("applies a looser policy at once, even when the one in force has yet to delete", async () => {
    leaving = { bytes: 0, count: 0 };
    await set({ confirmed: true });
    await policies.applyDue({
      organizationId: "org-1",
      kind: "conversations",
      at: IN_A_WEEK,
    });
    leaving = { bytes: 5, count: 1 };

    await expect(
      set({
        confirmed: true,
        revision: 2,
        limits: { ...NINETY_DAYS, maxAgeDays: 120 },
      }),
    ).resolves.toEqual({ revision: 3, effectiveAt: null });
  });

  it("refuses a policy confirmed over one that changed since, changing nothing", async () => {
    await set({ confirmed: true });

    await expect(
      set({ confirmed: true, limits: { ...NINETY_DAYS, keep: false } }),
    ).rejects.toThrow(StoragePolicyChangedException);

    await expect(
      policies.find("org-1", "conversations"),
    ).resolves.toMatchObject({ pending: { limits: { keep: true } } });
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
    vi.spyOn(late, "postpone").mockResolvedValue(false);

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

let heldUntil: Date | null = null;

function previewed(limits = NINETY_DAYS) {
  return new PreviewStoragePolicyQueryHandler(
    policies,
    registry(),
    { takesFromOthers },
    accounts,
    new ClockService(new FakeClockAdapter(NOW)),
    { heldUntil: () => Promise.resolve(heldUntil) },
  ).execute(new PreviewStoragePolicyQuery({ kind: "conversations", limits }));
}

describe("PreviewStoragePolicyQueryHandler", () => {
  beforeEach(() => {
    heldUntil = null;
  });

  it("announces what the policy removes and when, with the revision it is read at, deleting nothing", async () => {
    await expect(previewed()).resolves.toEqual({
      ...leaving,
      revision: 1,
      heldBytes: null,
      effectiveAt: IN_A_WEEK,
    });
    expect(prune).not.toHaveBeenCalled();
  });

  it("says how much of it exists nowhere else", async () => {
    preview.mockResolvedValueOnce({ ...leaving, heldBytes: 700 });

    await expect(previewed()).resolves.toMatchObject({ heldBytes: 700 });
  });

  it("starts after the hold of a restored server", async () => {
    heldUntil = new Date("2026-12-20T00:00:00.000Z");

    await expect(previewed()).resolves.toMatchObject({
      effectiveAt: heldUntil,
    });
  });

  it("says that it waits when it takes from the other kinds under the total limit", async () => {
    leaving = { bytes: 0, count: 0 };
    takesFromOthers.mockResolvedValueOnce(true);

    await expect(
      previewed({ ...NINETY_DAYS, maxAgeDays: null, whenFull: "stop" }),
    ).resolves.toMatchObject({ effectiveAt: IN_A_WEEK });
  });

  it("starts at once when it deletes nothing more", async () => {
    leaving = { bytes: 0, count: 0 };

    await expect(
      previewed({ ...NINETY_DAYS, maxAgeDays: null }),
    ).resolves.toMatchObject({ effectiveAt: null });
  });
});

function undo(revision: number | null = null) {
  return new UndoStoragePolicyCommandHandler(policies, accounts, {
    publish,
  }).execute(new UndoStoragePolicyCommand({ kind: "conversations", revision }));
}

describe("UndoStoragePolicyCommandHandler", () => {
  it("puts back the policy that was in place, nothing being deleted", async () => {
    await set({ confirmed: true });
    publish.mockClear();

    await expect(undo()).resolves.toEqual({ revision: 3 });

    await expect(conversations()).resolves.toEqual({
      ...firstPolicy("conversations", 20_000_000_000),
      revision: 3,
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      new StoragePolicyChangedEvent("conversations"),
    );
  });

  it("refuses to undo another deletion than the one that was read, which still waits", async () => {
    await set({ confirmed: true });
    publish.mockClear();

    await expect(undo(1)).rejects.toThrow(StoragePolicyChangedException);
    await expect(conversations()).resolves.toMatchObject({
      pending: { effectiveAt: IN_A_WEEK },
    });
    expect(publish).not.toHaveBeenCalled();

    await expect(undo(2)).resolves.toEqual({ revision: 3 });
  });

  it("refuses when nothing waits", async () => {
    await expect(undo()).rejects.toThrow(StorageNothingPendingException);
    await expect(undo(1)).rejects.toThrow(StorageNothingPendingException);
    expect(publish).not.toHaveBeenCalled();
  });
});
