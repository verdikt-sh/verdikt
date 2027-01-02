import { randomUUIDv7 } from "node:crypto";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
  type SyncJournalTables,
  type SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { SYNC_REFUSAL_CODES } from "@repo/server-contract/errors";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Client, Pool } from "pg";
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
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { DocumentsService } from "~/documents/documents.service";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import { SYNC_CHANNEL } from "~/libs/postgres/sync-sequence";
import type { PruneLimits } from "~/storage/domain/row-prune";
import type { Leftovers, StoredKind } from "~/storage/domain/stored-kind";
import type { StorageService } from "~/storage/storage.service";
import { PushMutationsCommand } from "~/sync/commands/push-mutations/push-mutations.command";
import { PushMutationsCommandHandler } from "~/sync/commands/push-mutations/push-mutations.command-handler";
import { ReplacedDocumentRepository } from "~/sync/database/replaced-document.repository";
import { StoredContentRepository } from "~/sync/database/stored-content.repository";
import { SyncPruneRepository } from "~/sync/database/sync-prune.repository";
import { SyncRepository } from "~/sync/database/sync.repository";
import type {
  Applied,
  SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";
import {
  type Mutation,
  MutationRegistry,
} from "~/sync/domain/mutation/mutation";
import { DocumentBlobsService } from "~/sync/services/document-blobs.service";
import { StoredContentService } from "~/sync/stored-content.service";

type Database = PostgresDatabase & SyncSeqTables & SyncJournalTables;

const NOW = new Date("2026-12-10T15:42:00.000Z");
const OLD = new Date("2026-06-01T10:00:00.000Z");
const RECENT = new Date("2026-12-09T10:00:00.000Z");
const OURS = "org-1";
const OTHERS = "org-2";
const ALEX = "member-alex";
const TASK = "0198f3a0-0000-7000-8000-000000000001";

const NINETY_DAYS: PruneLimits = {
  keep: true,
  maxAgeDays: 90,
  maxBytes: null,
  archivedBefore: null,
  grant: null,
};
const NOTHING: PruneLimits = {
  keep: false,
  maxAgeDays: null,
  maxBytes: null,
  archivedBefore: null,
  grant: null,
};

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;
let blobs: InMemoryBlobStoreAdapter;
let sync: SyncRepositoryPort;
let blobsService: DocumentBlobsService;
let kinds: Map<string, StoredKind>;
let leftovers: Leftovers;

const accounts = { organizationId: () => OURS } as AccountsService;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
  await sql`insert into auth_user (id, name, email, email_verified,
    created_at, updated_at)
    values (${ALEX}, 'Alex', 'alex@acme.test', true, ${NOW}, ${NOW})`.execute(
    db,
  );
});

beforeEach(async () => {
  await sql`truncate replaced_document, document, comment, comment_thread, task, task_activity, automation_copy, member_task_label, sync_counter,
    sync_client, sync_refused_mutation`.execute(db);
  blobs = new InMemoryBlobStoreAdapter();
  sync = new SyncRepository(db);
  const pruned = new SyncPruneRepository(db);
  const replaced = new ReplacedDocumentRepository(db);
  blobsService = new DocumentBlobsService(
    pruned,
    new DocumentsService(
      new BlobStoreService(blobs),
      new DocumentSettingsRepository(db),
    ),
    accounts,
    replaced,
  );
  kinds = new Map();
  const storage = {
    register: (kind: StoredKind) => {
      kinds.set(kind.name, kind);
    },
    registerFixed: () => undefined,
    registerLeftovers: (registered: Leftovers) => {
      leftovers = registered;
    },
    registerTasks: () => undefined,
  } as unknown as StorageService;
  new StoredContentService(
    new StoredContentRepository(db),
    pruned,
    blobsService,
    accounts,
    new ClockService(new FakeClockAdapter(NOW)),
    storage,
  ).onModuleInit();
  await db
    .insertInto("task")
    .values({
      ...synced({ at: OLD }),
      id: TASK,
      title: "Fix the cart",
      repo_name: "shop",
      repo_remote: null,
      branch: null,
      position: 1,
      archived_at: null,
      archived_documents: null,
    })
    .execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

async function prune(
  kind: "documents" | "comments",
  limits: PruneLimits,
): Promise<void> {
  await kinds.get(kind)?.prune(limits, () => undefined);
}

function synced({
  at,
  orgId = OURS,
}: {
  at: Date;
  orgId?: string | undefined;
}) {
  return {
    id: randomUUIDv7(),
    org_id: orgId,
    owner: ALEX,
    visibility: "organization",
    created_at: at,
    updated_at: at,
    deleted_at: null,
    sync_seq: "1",
  } as const;
}

async function addDocument({
  hash = randomUUIDv7(),
  at = OLD,
  orgId,
}: { hash?: string; at?: Date; orgId?: string } = {}): Promise<string> {
  const row = synced({ at, orgId });
  await db
    .insertInto("document")
    .values({
      ...row,
      task_id: TASK,
      path: `docs/${row.id}.md`,
      content_hash: hash,
      size: 700,
    })
    .execute();
  await blobs.put({
    key: blobKeyOf(orgId ?? OURS, hash),
    bytes: Buffer.from(hash),
  });
  return row.id;
}

async function addThread(
  comments: { at: Date; deletedAt?: Date }[],
  orgId?: string,
): Promise<string> {
  const row = synced({ at: OLD, orgId });
  await db
    .insertInto("comment_thread")
    .values({
      ...row,
      task_id: TASK,
      path: "docs/plan.md",
      anchor_json: `{"v":1,"exact":"The private plan"}`,
      resolved_at: null,
      resolved_by: null,
    })
    .execute();
  for (const { at, deletedAt = null } of comments) {
    await db
      .insertInto("comment")
      .values({
        ...synced({ at, orgId }),
        deleted_at: deletedAt,
        thread_id: row.id,
        body: "Why this?",
      })
      .execute();
  }
  return row.id;
}

function held(hash: string, orgId = OURS): Promise<boolean> {
  return blobs.has(blobKeyOf(orgId, hash));
}

async function living(
  table: "document" | "comment_thread" | "comment",
): Promise<string[]> {
  const rows = await db
    .selectFrom(table)
    .select("id")
    .where("deleted_at", "is", null)
    .orderBy("id")
    .execute();
  return rows.map(({ id }) => id);
}

function hashOf(letter: string): string {
  return letter.repeat(64);
}

function read(name: string, args: Record<string, unknown>): Mutation {
  const { mutation } = new MutationRegistry(DEFAULT_DOCUMENT_SETTINGS).read(
    name,
    {
      visibility: "organization",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      deletedAt: null,
      ...args,
    },
  );
  if (mutation === null) {
    throw new Error("the mutation is not one the server reads");
  }
  return mutation;
}

function documentSave(hash: string, id: string = randomUUIDv7()): Mutation {
  return read(SYNC_MUTATION_NAMES.DOCUMENT_SAVE, {
    id,
    taskId: TASK,
    path: "docs/plan.md",
    contentHash: hash,
    size: 64,
  });
}

function documentDeletion(hash: string, id: string): Mutation {
  return read(SYNC_MUTATION_NAMES.DOCUMENT_SAVE, {
    id,
    taskId: TASK,
    path: "docs/plan.md",
    contentHash: hash,
    size: 64,
    deletedAt: NOW.toISOString(),
  });
}

function apply(mutation: Mutation, hasBlob = held): Promise<Applied> {
  return applyAt(NOW, { mutation, hasBlob });
}

function applyAt(
  at: Date,
  { mutation, hasBlob = held }: { mutation: Mutation; hasBlob?: typeof held },
): Promise<Applied> {
  return sync.apply({
    memberId: ALEX,
    clientId: randomUUIDv7(),
    mutationId: 1,
    at,
    organizationId: OURS,
    mutation,
    keep: true,
    managesLabels: false,
    hasBlob: (hash) => hasBlob(hash),
  });
}

async function openTransaction() {
  const writing = await db.startTransaction().execute();
  onTestFinished(async () => {
    if (!writing.isCommitted) {
      await writing.rollback().execute();
    }
  });
  return writing;
}

async function waitForLock(): Promise<void> {
  await vi.waitFor(async () => {
    const { rows } =
      await sql`select pid from pg_locks where not granted`.execute(db);
    expect(rows).not.toHaveLength(0);
  });
}

function gate() {
  const opened = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  onTestFinished(() => {
    opened.resolve();
  });
  return {
    pass: async () => {
      reached.resolve();
      await opened.promise;
    },
    reached: reached.promise,
    open: () => {
      opened.resolve();
    },
  };
}

describe("the content of a deleted document", () => {
  it("stays while another live document shares it, and goes with the last one", async () => {
    const hash = hashOf("a");
    await addDocument({ hash, at: OLD });
    const kept = await addDocument({ hash, at: RECENT });

    await prune("documents", NINETY_DAYS);

    await expect(living("document")).resolves.toEqual([kept]);
    await expect(held(hash)).resolves.toBe(true);

    await prune("documents", NOTHING);

    await expect(living("document")).resolves.toEqual([]);
    await expect(held(hash)).resolves.toBe(false);
  });

  it("goes at the next prune when an erasure failed", async () => {
    const hash = hashOf("b");
    await addDocument({ hash });
    vi.spyOn(blobs, "delete").mockRejectedValueOnce(new Error("no store"));

    await expect(prune("documents", NINETY_DAYS)).rejects.toThrow("no store");
    await expect(held(hash)).resolves.toBe(true);
    await prune("documents", NINETY_DAYS);

    await expect(held(hash)).resolves.toBe(false);
  });

  it("is asked for again when a device saves a document while it is erased", async () => {
    const hash = hashOf("c");
    await addDocument({ hash });
    const erasing = gate();
    const erase = blobs.delete.bind(blobs);
    vi.spyOn(blobs, "delete").mockImplementationOnce(async (key) => {
      await erasing.pass();
      await erase(key);
    });

    const pruning = prune("documents", NINETY_DAYS);
    await erasing.reached;
    const saving = apply(documentSave(hash));
    await waitForLock();
    erasing.open();
    await pruning;

    await expect(saving).resolves.toEqual({
      status: "refused",
      code: SYNC_REFUSAL_CODES.BLOB_NOT_FOUND,
    });
    await blobs.put({ key: blobKeyOf(OURS, hash), bytes: Buffer.from("c") });
    await expect(apply(documentSave(hash))).resolves.toMatchObject({
      status: "applied",
      prunedHash: null,
    });
    await prune("documents", NINETY_DAYS);
    await expect(held(hash)).resolves.toBe(true);
  });

  it("is kept when a device is saving a document that has it", async () => {
    const hash = hashOf("d");
    await addDocument({ hash });
    const saved = gate();

    const saving = apply(documentSave(hash), async (asked) => {
      await saved.pass();
      return held(asked);
    });
    await saved.reached;
    const pruning = prune("documents", NINETY_DAYS);
    await waitForLock();
    saved.open();

    await expect(saving).resolves.toMatchObject({ status: "applied" });
    await pruning;
    await expect(held(hash)).resolves.toBe(true);
  });

  it("does not fail the push that sent it, when it cannot be erased", async () => {
    const hash = hashOf("e");
    await blobs.put({ key: blobKeyOf(OURS, hash), bytes: Buffer.from("e") });
    vi.spyOn(blobs, "delete").mockRejectedValueOnce(new Error("no store"));
    const logger = { warn: vi.fn() };
    const handler = new PushMutationsCommandHandler(
      sync,
      accounts,
      new ClockService(new FakeClockAdapter(NOW)),
      new DocumentsService(
        new BlobStoreService(blobs),
        new DocumentSettingsRepository(db),
      ),
      { keeps: () => Promise.resolve(false) } as unknown as StorageService,
      blobsService,
      logger,
    );
    const { name, args } = documentSave(hash);

    const { results } = await handler.execute(
      new PushMutationsCommand({
        memberId: ALEX,
        managesLabels: false,
        clientId: randomUUIDv7(),
        mutations: [{ id: 1, name, args }],
      }),
    );

    expect(results).toEqual([{ id: 1, status: "applied", code: null }]);
    expect(logger.warn).toHaveBeenCalledOnce();
    await expect(held(hash)).resolves.toBe(true);
    await prune("documents", NINETY_DAYS);
    await expect(held(hash)).resolves.toBe(false);
  });
});

const JUST_AFTER = new Date(NOW.getTime() + 1);

async function eraseBefore(before: Date) {
  const erased = { bytes: 0, count: 0 };
  await leftovers.erase(before, ({ bytes, count }) => {
    erased.bytes += bytes;
    erased.count += count;
  });
  return erased;
}

async function replacedHashes(): Promise<string[]> {
  const rows = await db
    .selectFrom("replaced_document")
    .select("content_hash")
    .orderBy("content_hash")
    .execute();
  return rows.map((row) => row.content_hash);
}

async function savedContent(hash: string, id: string): Promise<void> {
  await blobs.put({ key: blobKeyOf(OURS, hash), bytes: Buffer.from("x") });
  await expect(apply(documentSave(hash, id))).resolves.toMatchObject({
    status: "applied",
  });
}

describe("the content a document no longer has", () => {
  it("is kept until it is old enough, whatever the policy of the documents", async () => {
    const id = randomUUIDv7();
    await savedContent(hashOf("1"), id);
    await savedContent(hashOf("2"), id);
    await savedContent(hashOf("3"), id);

    await expect(replacedHashes()).resolves.toEqual([hashOf("1"), hashOf("2")]);
    await prune("documents", NINETY_DAYS);
    await expect(held(hashOf("1"))).resolves.toBe(true);

    await eraseBefore(JUST_AFTER);

    await expect(replacedHashes()).resolves.toEqual([]);
    await expect(held(hashOf("1"))).resolves.toBe(false);
    await expect(held(hashOf("2"))).resolves.toBe(false);
    await expect(held(hashOf("3"))).resolves.toBe(true);
  });

  it("is no longer replaced once a document has it again", async () => {
    const id = randomUUIDv7();
    await savedContent(hashOf("1"), id);
    await savedContent(hashOf("2"), id);
    await savedContent(hashOf("1"), id);

    await expect(replacedHashes()).resolves.toEqual([hashOf("2")]);
    await eraseBefore(JUST_AFTER);

    await expect(held(hashOf("1"))).resolves.toBe(true);
    await expect(held(hashOf("2"))).resolves.toBe(false);
  });

  it("stays while another live document names it, and counts once none does", async () => {
    const [first, second] = [randomUUIDv7(), randomUUIDv7()];
    await savedContent(hashOf("1"), first);
    await savedContent(hashOf("1"), second);
    await savedContent(hashOf("2"), first);

    await expect(replacedHashes()).resolves.toEqual([]);
    await eraseBefore(JUST_AFTER);
    await expect(held(hashOf("1"))).resolves.toBe(true);

    await savedContent(hashOf("3"), second);
    await expect(replacedHashes()).resolves.toEqual([hashOf("1")]);
  });

  it("goes with the last document that had it when the documents are pruned", async () => {
    const [first, second] = [randomUUIDv7(), randomUUIDv7()];
    await savedContent(hashOf("1"), first);
    await savedContent(hashOf("1"), second);
    await expect(
      apply(documentDeletion(hashOf("1"), first)),
    ).resolves.toMatchObject({ status: "applied" });

    await prune("documents", NOTHING);

    await expect(replacedHashes()).resolves.toEqual([]);
    await expect(held(hashOf("1"))).resolves.toBe(false);
  });

  it("forgets what an earlier version recorded while a live document had it", async () => {
    await savedContent(hashOf("1"), randomUUIDv7());
    const record = {
      org_id: OURS,
      size: 64,
      replaced_at: OLD,
    };
    await db
      .insertInto("replaced_document")
      .values([
        { ...record, content_hash: hashOf("1") },
        { ...record, content_hash: hashOf("2") },
      ])
      .execute();

    await postgresMigrations["0044-forget-live-replaced-documents"]?.up(db);

    await expect(
      db.selectFrom("replaced_document").select("content_hash").execute(),
    ).resolves.toEqual([{ content_hash: hashOf("2") }]);
  });

  it("counts once when its last two documents give it up at once", async () => {
    const [first, second] = [randomUUIDv7(), randomUUIDv7()];
    await savedContent(hashOf("1"), first);
    await savedContent(hashOf("1"), second);
    for (const letter of ["2", "3"]) {
      await blobs.put({
        key: blobKeyOf(OURS, hashOf(letter)),
        bytes: Buffer.from("x"),
      });
    }
    const writing = gate();
    const saving = apply(documentSave(hashOf("2"), first), async (asked) => {
      await writing.pass();
      return held(asked);
    });
    await writing.reached;
    const other = apply(documentSave(hashOf("3"), second));
    await waitForLock();
    writing.open();

    await expect(Promise.all([saving, other])).resolves.toMatchObject([
      { status: "applied" },
      { status: "applied" },
    ]);
    await expect(replacedHashes()).resolves.toEqual([hashOf("1")]);
  });

  it("lets two documents swap their contents at once", async () => {
    const [first, second] = [randomUUIDv7(), randomUUIDv7()];
    let [mine, theirs] = [hashOf("1"), hashOf("2")];
    await savedContent(mine, first);
    await savedContent(theirs, second);
    for (let round = 0; round < 20; round += 1) {
      [mine, theirs] = [theirs, mine];
      await expect(
        Promise.all([
          apply(documentSave(mine, first)),
          apply(documentSave(theirs, second)),
        ]),
      ).resolves.toMatchObject([{ status: "applied" }, { status: "applied" }]);
    }

    await expect(replacedHashes()).resolves.toEqual([]);
  });

  it("is what a deleted document leaves", async () => {
    const id = randomUUIDv7();
    await savedContent(hashOf("1"), id);

    await expect(
      apply(documentDeletion(hashOf("1"), id)),
    ).resolves.toMatchObject({ status: "applied" });

    await expect(replacedHashes()).resolves.toEqual([hashOf("1")]);
  });

  it("goes once old enough, and not during a hold", async () => {
    for (const [letter, replacedAt] of [
      ["1", OLD],
      ["2", RECENT],
      ["3", NOW],
    ] as const) {
      await blobs.put({
        key: blobKeyOf(OURS, hashOf(letter)),
        bytes: Buffer.from("x"),
      });
      await db
        .insertInto("replaced_document")
        .values({
          org_id: OURS,
          content_hash: hashOf(letter),
          size: 10,
          replaced_at: replacedAt,
        })
        .execute();
    }
    await sql`insert into storage_hold (org_id, mark, held_until)
      values (${OURS}, 1, now() + interval '1 day')`.execute(db);

    await expect(eraseBefore(NOW)).resolves.toEqual({ bytes: 0, count: 0 });
    await expect(held(hashOf("1"))).resolves.toBe(true);

    await sql`truncate storage_hold`.execute(db);
    await expect(eraseBefore(NOW)).resolves.toEqual({ bytes: 20, count: 2 });
    await expect(replacedHashes()).resolves.toEqual([hashOf("3")]);
    await expect(held(hashOf("1"))).resolves.toBe(false);
    await expect(held(hashOf("3"))).resolves.toBe(true);
  });

  it("is erased at the next hour when the store failed", async () => {
    const id = randomUUIDv7();
    await savedContent(hashOf("1"), id);
    await savedContent(hashOf("2"), id);
    vi.spyOn(blobs, "delete").mockRejectedValueOnce(new Error("no store"));

    await expect(eraseBefore(JUST_AFTER)).rejects.toThrow("no store");
    await expect(replacedHashes()).resolves.toEqual([hashOf("1")]);
    await eraseBefore(JUST_AFTER);

    await expect(held(hashOf("1"))).resolves.toBe(false);
  });
});

function taskSave(archivedAt: Date | null): Mutation {
  return read(SYNC_MUTATION_NAMES.TASK_SAVE, {
    id: TASK,
    title: "Fix the cart",
    repoName: "shop",
    branch: null,
    position: 1,
    state: archivedAt === null ? "on" : "archived",
    pinned: false,
    archivedAt: archivedAt?.toISOString() ?? null,
    archivedDocuments: null,
  });
}

async function leaves(archivedBefore: Date): Promise<boolean> {
  const announced = await kinds
    .get("documents")
    ?.preview({ ...NOTHING, keep: true, archivedBefore });
  return announced?.count === 1;
}

describe("what a task held once it is archived", () => {
  const WRONG_CLOCK = new Date("2001-01-01T00:00:00.000Z");
  const DAY_MS = 86_400_000;
  const LATER = new Date(NOW.getTime() + 40 * DAY_MS);

  it("counts its days from the day the server saw the archive, whatever the clock of the device", async () => {
    await addDocument();
    await expect(apply(taskSave(WRONG_CLOCK))).resolves.toMatchObject({
      status: "applied",
    });

    await expect(leaves(NOW)).resolves.toBe(false);
    await prune("documents", { ...NOTHING, keep: true, archivedBefore: NOW });
    await expect(living("document")).resolves.toHaveLength(1);
    await expect(leaves(new Date(NOW.getTime() + 1))).resolves.toBe(true);
  });

  it("counts them from the date of the device when it is the later one", async () => {
    await addDocument();
    await apply(taskSave(new Date(NOW.getTime() + 10 * DAY_MS)));

    await expect(leaves(new Date(NOW.getTime() + DAY_MS))).resolves.toBe(false);
  });

  it("goes on counting when the task is saved again, and starts again with a new archive", async () => {
    await addDocument();
    await apply(taskSave(WRONG_CLOCK));
    await applyAt(LATER, { mutation: taskSave(WRONG_CLOCK) });
    await expect(leaves(LATER)).resolves.toBe(true);

    await applyAt(LATER, { mutation: taskSave(null) });
    await expect(leaves(LATER)).resolves.toBe(false);
    await applyAt(LATER, { mutation: taskSave(WRONG_CLOCK) });
    await expect(leaves(LATER)).resolves.toBe(false);
  });

  it("counts them from the update of the server for a task archived before", async () => {
    await addDocument();
    await db.updateTable("task").set({ archived_at: WRONG_CLOCK }).execute();
    const { rows } = await sql<{ at: Date }>`select now() as at`.execute(db);
    const updatedFrom = rows[0]?.at ?? new Date();
    await db.schema.alterTable("task").dropColumn("archive_seen_at").execute();

    await postgresMigrations["0045-add-task-archive-seen"]?.up(db);

    await apply(taskSave(WRONG_CLOCK));
    await expect(leaves(updatedFrom)).resolves.toBe(false);
    await expect(leaves(new Date(Date.now() + DAY_MS))).resolves.toBe(true);
  });

  it("deletes nothing of a task whose archive was not seen, until it is", async () => {
    await addDocument();
    await db
      .updateTable("task")
      .set({ archived_at: WRONG_CLOCK, archive_seen_at: null })
      .execute();
    await expect(leaves(LATER)).resolves.toBe(false);

    await apply(taskSave(WRONG_CLOCK));
    await expect(leaves(LATER)).resolves.toBe(true);
  });
});

describe("the rows of a prune", () => {
  it("are numbered one by one, and announced once", async () => {
    await db
      .insertInto("sync_counter")
      .values({ org_id: OURS, sync_seq: "40" })
      .execute();
    const ids = [await addDocument(), await addDocument(), await addDocument()];
    const listener = new Client({
      connectionString: container.getConnectionUri(),
    });
    await listener.connect();
    onTestFinished(() => listener.end());
    const announced: unknown[] = [];
    listener.on("notification", ({ payload }) => {
      announced.push(JSON.parse(payload ?? "null"));
    });
    await listener.query(`listen ${SYNC_CHANNEL}`);

    await prune("documents", NINETY_DAYS);

    const rows = await db
      .selectFrom("document")
      .selectAll()
      .orderBy("sync_seq")
      .execute();
    expect(rows.map(({ sync_seq }) => Number(sync_seq))).toEqual([41, 42, 43]);
    expect(rows.map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
    for (const row of rows) {
      expect(row).toMatchObject({
        path: `docs/${row.id}.md`,
        size: 700,
        deleted_at: NOW,
        updated_at: NOW,
        pruned_through: OLD,
      });
    }
    await listener.query("select 1");
    expect(announced).toEqual([{ organizationId: OURS, seq: 43 }]);
  });

  it("carry a later date even when the device's clock was ahead of the server's", async () => {
    const ahead = new Date("2027-01-01T00:00:00.000Z");
    await addDocument({ at: ahead });

    await prune("documents", NOTHING);

    await expect(
      db.selectFrom("document").selectAll().executeTakeFirst(),
    ).resolves.toMatchObject({
      pruned_through: ahead,
      updated_at: new Date("2027-01-01T00:00:00.001Z"),
    });
  });

  it("leave no document over the limit, however many there are", async () => {
    await addDocument();
    await sql`insert into document select (jsonb_populate_record(
      document, jsonb_build_object('id', gen_random_uuid()))).*
      from document, generate_series(1, 1100)`.execute(db);
    const kept = await addDocument({ at: RECENT });

    await prune("documents", NINETY_DAYS);

    await expect(living("document")).resolves.toEqual([kept]);
  });

  it("leave no comment over the limit, however many threads there are", async () => {
    await sql`insert into comment_thread (id, org_id, owner, visibility,
        created_at, updated_at, sync_seq, task_id, path, anchor_json)
      select 'thread-' || n, ${OURS}, ${ALEX}, 'organization', ${OLD}, ${OLD},
        1, ${TASK}, 'docs/plan.md', '{}' from generate_series(1, 250) as n`.execute(
      db,
    );
    await sql`insert into comment (id, org_id, owner, visibility,
        created_at, updated_at, sync_seq, thread_id, body)
      select 'comment-' || n, ${OURS}, ${ALEX}, 'organization', ${OLD}, ${OLD},
        1, 'thread-' || n, 'Why this?' from generate_series(1, 250) as n`.execute(
      db,
    );

    await prune("comments", NINETY_DAYS);

    await expect(living("comment_thread")).resolves.toEqual([]);
    await expect(living("comment")).resolves.toEqual([]);
  });

  it("are the organization's own", async () => {
    const hash = hashOf("f");
    await addDocument();
    const document = await addDocument({ hash, orgId: OTHERS });
    await addThread([{ at: OLD }]);
    const thread = await addThread([{ at: OLD }], OTHERS);

    await prune("documents", NOTHING);
    await prune("comments", NOTHING);

    await expect(living("document")).resolves.toEqual([document]);
    await expect(living("comment_thread")).resolves.toEqual([thread]);
    await expect(held(hash, OTHERS)).resolves.toBe(true);
  });
});

describe("a pruned thread", () => {
  it("is as old as its last comment, and goes whole", async () => {
    const kept = await addThread([{ at: OLD }, { at: RECENT }]);
    await addThread([{ at: OLD }, { at: OLD, deletedAt: OLD }]);
    const keptComments = await db
      .selectFrom("comment")
      .select("id")
      .where("thread_id", "=", kept)
      .orderBy("id")
      .execute();

    await prune("comments", NINETY_DAYS);

    await expect(living("comment_thread")).resolves.toEqual([kept]);
    await expect(living("comment")).resolves.toEqual(
      keptComments.map(({ id }) => id),
    );
  });

  it("leaves nothing that was written in it, and is numbered after its comments", async () => {
    const id = await addThread([{ at: OLD }, { at: OLD, deletedAt: OLD }]);

    await prune("comments", NINETY_DAYS);

    const thread = await db
      .selectFrom("comment_thread")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    const comments = await db.selectFrom("comment").selectAll().execute();
    expect(thread.anchor_json).not.toContain("private plan");
    expect(comments.map(({ body }) => body)).toEqual(["", ""]);
    expect(
      comments.every((row) => Number(row.sync_seq) < Number(thread.sync_seq)),
    ).toBe(true);
  });

  it("goes when its author had deleted it and comments were left under it", async () => {
    const id = await addThread([{ at: OLD }]);
    await db
      .updateTable("comment_thread")
      .set({ deleted_at: OLD })
      .where("id", "=", id)
      .execute();

    await prune("comments", NINETY_DAYS);

    await expect(living("comment")).resolves.toEqual([]);
  });
});

describe("what a member writes while a prune waits", () => {
  it("keeps the document they save", async () => {
    const id = await addDocument();
    const writing = await openTransaction();
    await writing
      .updateTable("document")
      .set({ updated_at: RECENT, content_hash: hashOf("9") })
      .where("id", "=", id)
      .execute();

    const pruning = prune("documents", NINETY_DAYS);
    await waitForLock();
    await writing.commit().execute();
    await pruning;

    await expect(living("document")).resolves.toEqual([id]);
  });

  it("keeps the thread they comment", async () => {
    const id = await addThread([{ at: OLD }]);
    const writing = await openTransaction();
    await writing
      .selectFrom("comment_thread")
      .select("id")
      .where("id", "=", id)
      .forKeyShare()
      .execute();
    await writing
      .insertInto("comment")
      .values({
        ...synced({ at: RECENT }),
        thread_id: id,
        body: "Still relevant.",
      })
      .execute();

    const pruning = prune("comments", NINETY_DAYS);
    await waitForLock();
    await writing.commit().execute();
    await pruning;

    await expect(living("comment_thread")).resolves.toEqual([id]);
    await expect(living("comment")).resolves.toHaveLength(2);
  });
});
