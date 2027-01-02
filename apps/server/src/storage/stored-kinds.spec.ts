import { randomUUIDv7 } from "node:crypto";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
  type SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { ConversationPruningRepository } from "~/conversations/database/conversation-pruning.repository";
import { chunkKeyOf } from "~/conversations/domain/conversation-copy/chunk-key";
import { StoredConversationsService } from "~/conversations/stored-conversations.service";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { DocumentsService } from "~/documents/documents.service";
import { FrictionRepository } from "~/frictions/database/friction.repository";
import { StoredFrictionsService } from "~/frictions/stored-frictions.service";
import { deleteLeavingRows } from "~/libs/postgres/leaving-rows.repository";
import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";
import { StoredLoadService } from "~/load/stored-load.service";
import { SkillUseFiguresRepository } from "~/skill-uses/database/skill-use-figures.repository";
import { StoredSkillUsesService } from "~/skill-uses/stored-skill-uses.service";
import type { PruneLimits } from "~/storage/domain/row-prune";
import {
  type FixedKind,
  type StoredKind,
  type StoredKindName,
  STORED_KINDS,
  type StoredSize,
} from "~/storage/domain/stored-kind";
import type { StoredTasks } from "~/storage/domain/stored-task";
import type { StorageService } from "~/storage/storage.service";
import { ReplacedDocumentRepository } from "~/sync/database/replaced-document.repository";
import { StoredContentRepository } from "~/sync/database/stored-content.repository";
import { SyncPruneRepository } from "~/sync/database/sync-prune.repository";
import { DocumentBlobsService } from "~/sync/services/document-blobs.service";
import { StoredContentService } from "~/sync/stored-content.service";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const OURS = "org-1";
const OTHERS = "org-2";
const LONG = Array.from({ length: 500 }, () => randomUUIDv7()).join(" ");

type Database = PostgresDatabase & SyncSeqTables;

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;
let kinds: Map<StoredKindName, StoredKind>;
const fixed = new Map<string, FixedKind>();
let tasks: StoredTasks;
let blobs: InMemoryBlobStoreAdapter;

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
  await addTask();
  kinds = new Map();
  const storage = {
    register: (kind: StoredKind) => {
      kinds.set(kind.name, kind);
    },
    registerFixed: (kind: FixedKind) => {
      fixed.set(kind.name, kind);
    },
    registerTasks: (registered: StoredTasks) => {
      tasks = registered;
    },
  } as unknown as StorageService;
  blobs = new InMemoryBlobStoreAdapter();
  const clock = new ClockService(new FakeClockAdapter(NOW));
  const accounts = { organizationId: () => OURS } as AccountsService;
  const pruned = new SyncPruneRepository(db);
  const replaced = new ReplacedDocumentRepository(db);
  for (const owner of [
    new StoredConversationsService(
      new ConversationCopyRepository(db),
      new ConversationPruningService(
        new ConversationPruningRepository(db),
        new BlobStoreService(blobs),
        accounts,
        clock,
      ),
      accounts,
      storage,
    ),
    new StoredContentService(
      new StoredContentRepository(db),
      pruned,
      new DocumentBlobsService(
        pruned,
        new DocumentsService(
          new BlobStoreService(blobs),
          new DocumentSettingsRepository(db),
        ),
        accounts,
        replaced,
      ),
      accounts,
      clock,
      storage,
      replaced,
    ),
    new StoredFrictionsService(
      new FrictionRepository(db),
      accounts,
      clock,
      storage,
    ),
    new StoredSkillUsesService(
      new SkillUseFiguresRepository(db),
      accounts,
      clock,
      storage,
    ),
    new StoredLoadService(new MemberLoadHourRepository(db), clock, storage),
  ]) {
    owner.onModuleInit();
  }
});

afterEach(async () => {
  await db.deleteFrom("conversation_copy").execute();
  await db.deleteFrom("document").execute();
  await db.deleteFrom("replaced_document").execute();
  await db.deleteFrom("comment").execute();
  await db.deleteFrom("comment_thread").execute();
  await db.deleteFrom("friction").execute();
  await db.deleteFrom("skill_use").execute();
  await db.deleteFrom("flow_step_start").execute();
  await db.deleteFrom("member_load_hour").execute();
  await db.deleteFrom("task").where("id", "=", "task-2").execute();
  await db.updateTable("task").set({ archived_at: null }).execute();
  await sql`truncate storage_policy, storage_limit, storage_hold`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function measure(name: StoredKindName): Promise<StoredSize | undefined> {
  return kinds.get(name)?.measure() ?? Promise.resolve(undefined);
}

function synced(
  orgId: string,
  { deletedAt = null, at = NOW }: { deletedAt?: Date | null; at?: Date } = {},
) {
  return {
    id: randomUUIDv7(),
    org_id: orgId,
    owner: "member-alex",
    visibility: "organization",
    created_at: at,
    updated_at: at,
    deleted_at: deletedAt,
    sync_seq: "1",
  } as const;
}

async function addTask(id = "task-1"): Promise<void> {
  await db
    .insertInto("task")
    .values({
      ...synced(OURS),
      id,
      title: "Fix the cart",
      repo_name: "shop",
      repo_remote: null,
      branch: null,
      position: 1,
      archived_at: null,
      archived_documents: null,
    })
    .execute();
}

async function archive(taskId: "task-1" | "task-2"): Promise<void> {
  if (taskId === "task-2") {
    await addTask(taskId);
  }
  await db
    .updateTable("task")
    .set({ archived_at: daysAgo(3), archive_seen_at: daysAgo(3) })
    .where("id", "=", taskId)
    .execute();
}

async function pruneAfter(
  set: PruneLimits,
  meanwhile: () => Promise<unknown>,
): Promise<void> {
  const listing = new ConversationPruningRepository(db);
  const once = vi
    .spyOn(ConversationPruningRepository.prototype, "listLeaving")
    .mockImplementationOnce(async (prune) => {
      const leaving = await listing.listLeaving(prune);
      await meanwhile();
      return leaving;
    });
  await prunable("conversations").prune(set);
  once.mockRestore();
}

async function untilOneWaits(): Promise<void> {
  await vi.waitFor(async () => {
    const { rows } = await sql`
      select 1 from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`.execute(
      db,
    );
    expect(rows).not.toEqual([]);
  });
}

async function addConversation(orgId: string): Promise<void> {
  await db
    .insertInto("conversation_copy")
    .values({
      id: randomUUIDv7(),
      org_id: orgId,
      owner: "member-alex",
      task_id: "task-1",
      session_id: randomUUIDv7(),
      conversation_id: randomUUIDv7(),
      chunks: 1,
      raw_bytes: 5_000,
      stored_bytes: 1_000,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
}

async function addDocument(document: {
  orgId?: string;
  hash: string;
  size: number;
  deletedAt?: Date;
  at?: Date;
}): Promise<void> {
  await db
    .insertInto("document")
    .values({
      ...synced(document.orgId ?? OURS, document),
      task_id: "task-1",
      path: randomUUIDv7(),
      content_hash: document.hash,
      size: document.size,
    })
    .execute();
}

async function addReplaced(orgId: string, at: Date): Promise<void> {
  await db
    .insertInto("replaced_document")
    .values({
      org_id: orgId,
      content_hash: randomUUIDv7(),
      size: 700,
      owner: "member-alex",
      task_id: "task-1",
      replaced_at: at,
    })
    .execute();
}

async function addThread(orgId: string, at: Date = NOW): Promise<string> {
  const row = synced(orgId, { at });
  await db
    .insertInto("comment_thread")
    .values({
      ...row,
      task_id: "task-1",
      path: "docs/plan.md",
      anchor_json: "{}",
      resolved_at: null,
      resolved_by: null,
    })
    .execute();
  return row.id;
}

async function addComment(
  threadId: string,
  {
    orgId = OURS,
    ...dates
  }: { orgId?: string; deletedAt?: Date; at?: Date } = {},
): Promise<void> {
  await db
    .insertInto("comment")
    .values({
      ...synced(orgId, dates),
      thread_id: threadId,
      body: "Why this?",
    })
    .execute();
}

async function addFriction(
  orgId: string,
  { sentence = "Slow.", at = NOW }: { sentence?: string; at?: Date } = {},
): Promise<void> {
  await db
    .insertInto("friction")
    .values({
      id: randomUUIDv7(),
      member_id: "member-alex",
      org_id: orgId,
      task_id: "task-1",
      session_id: "session-1",
      repo_name: "shop",
      repo_remote: null,
      sentence,
      model: null,
      claude_code_version: null,
      reported_at: at,
      received_at: NOW,
    })
    .execute();
}

async function addUse(orgId: string, at = NOW): Promise<void> {
  await db
    .insertInto("skill_use")
    .values({
      id: randomUUIDv7(),
      org_id: orgId,
      member_id: "member-alex",
      at,
      skill: "acme:review",
      level: "organisation",
      caller: "person",
      flow: null,
      flow_level: null,
      flow_run: null,
      flow_step: null,
      flow_steps: null,
      repo: "shop",
      task_id: "task-1",
      session_id: "session-1",
      conversation_id: null,
      model: null,
      effort: null,
      created_at: NOW,
    })
    .execute();
}

async function addStepStart(orgId: string, at = NOW): Promise<void> {
  await db
    .insertInto("flow_step_start")
    .values({
      org_id: orgId,
      id: randomUUIDv7(),
      member_id: "member-alex",
      at,
      flow: "ship",
      flow_level: "organisation",
      flow_run: "run-1",
      task_id: "task-1",
      flow_step: 0,
      flow_steps: 2,
      repo: null,
      created_at: NOW,
    })
    .execute();
}

async function addLoadHour(hour = NOW): Promise<void> {
  await db
    .insertInto("member_load_hour")
    .values({
      member_id: "member-alex",
      device_id: randomUUIDv7(),
      hour,
      subject: "task",
      subject_key: "task-1",
      part: "script",
      repo_name: "shop",
      repo_remote: null,
      task_id: "task-1",
      cpu_median: 1,
      cpu_peak: 2,
      memory_median: "1",
      memory_peak: "2",
      minutes: 60,
      versions_json: "{}",
      commits_json: "{}",
      skills_json: "{}",
      flows_json: "{}",
      machine_chip: "Apple M3",
      machine_cores: 8,
      machine_memory: "1",
      os: "darwin",
      os_version: "24.1.0",
      created_at: NOW,
    })
    .execute();
}

interface CopyInput {
  orgId?: string;
  updatedAt?: Date;
  sizes: readonly number[];
  sideOf?: string;
}

async function addCopy({
  orgId = OURS,
  updatedAt = NOW,
  sizes,
  sideOf,
}: CopyInput): Promise<string> {
  const id = randomUUIDv7();
  await db
    .insertInto("conversation_copy")
    .values({
      id,
      org_id: orgId,
      owner: "member-alex",
      task_id: "task-1",
      session_id: randomUUIDv7(),
      conversation_id: randomUUIDv7(),
      chunks: sizes.length,
      raw_bytes: sizes.length * 1_000,
      stored_bytes: sizes.reduce((total, size) => total + size, 0),
      created_at: updatedAt,
      updated_at: updatedAt,
      ...(sideOf === undefined
        ? {}
        : {
            side_of: sideOf,
            side_path: `subagents/${id}`,
            whole_hash: "a".repeat(64),
          }),
    })
    .execute();
  for (const [seq, size] of sizes.entries()) {
    await db
      .insertInto("conversation_chunk")
      .values({
        copy_id: id,
        seq,
        start: seq * 1_000,
        raw_size: 1_000,
        stored_size: size,
        hash: String(seq).repeat(64),
        created_at: updatedAt,
      })
      .execute();
    await blobs.put({
      key: blobOf(id, { seq, orgId }),
      bytes: new Uint8Array(size),
    });
  }
  return id;
}

function blobOf(
  copyId: string,
  { seq, orgId = OURS }: { seq: number; orgId?: string },
): string {
  return chunkKeyOf({
    organizationId: orgId,
    copyId,
    seq,
    hash: String(seq).repeat(64),
  });
}

function copyOf(id: string): Promise<unknown> {
  return db
    .selectFrom("conversation_copy")
    .select(["chunks", "raw_bytes", "stored_bytes", "pruned_chunks"])
    .where("id", "=", id)
    .executeTakeFirst();
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * 86_400_000);
}

function limits(overrides: Partial<PruneLimits> = {}): PruneLimits {
  return {
    keep: true,
    maxAgeDays: null,
    maxBytes: null,
    archivedBefore: null,
    grant: null,
    ...overrides,
  };
}

let deleted: StoredSize;

function prunable(
  name: StoredKindName,
): Omit<StoredKind, "prune"> & { prune(limits: PruneLimits): Promise<void> } {
  const kind = kinds.get(name);
  if (kind === undefined) {
    throw new Error(`no module stores ${name}`);
  }
  return {
    ...kind,
    prune: (set) => {
      deleted = { bytes: 0, count: 0 };
      return kind.prune(set, ({ bytes, count }) => {
        deleted = {
          bytes: deleted.bytes + bytes,
          count: deleted.count + count,
        };
      });
    },
  };
}

const ADD_AGED: Record<
  StoredKindName,
  (orgId: string, at: Date) => Promise<unknown>
> = {
  conversations: (orgId, updatedAt) =>
    addCopy({ orgId, updatedAt, sizes: [400] }),
  documents: (orgId, at) =>
    addDocument({ orgId, hash: randomUUIDv7(), size: 700, at }),
  comments: async (orgId, at) => {
    await addComment(await addThread(orgId, at), { orgId, at });
  },
  frictions: (orgId, at) => addFriction(orgId, { at }),
  "skill-uses": addUse,
  load: (orgId, at) => (orgId === OURS ? addLoadHour(at) : Promise.resolve()),
  "replaced-documents": addReplaced,
};

describe("a stored kind that can be pruned", () => {
  afterEach(async () => {
    await blobs.deletePrefix("conversations");
  });

  it.each(
    STORED_KINDS.flatMap((name) =>
      [
        { rule: "nothing", set: limits(), archived: null, leaving: 0 },
        {
          rule: "an age",
          set: limits({ maxAgeDays: 30 }),
          archived: null,
          leaving: 2,
        },
        {
          rule: "Keep off",
          set: limits({ keep: false }),
          archived: null,
          leaving: 4,
        },
        {
          rule: "an archived task",
          set: limits({ archivedBefore: daysAgo(1) }),
          archived: "task-1" as const,
          leaving: 4,
        },
        {
          rule: "a task archived too recently",
          set: limits({ archivedBefore: daysAgo(4) }),
          archived: "task-1" as const,
          leaving: 0,
        },
        {
          rule: "another archived task",
          set: limits({ archivedBefore: daysAgo(1) }),
          archived: "task-2" as const,
          leaving: 0,
        },
      ].map((policy) => ({ name, ...policy })),
    ),
  )(
    "loses exactly what its preview announces: $name under $rule",
    async ({ name, set, archived, leaving }) => {
      if (archived !== null) {
        await archive(archived);
      }
      for (const days of [0, 29, 31, 90]) {
        await ADD_AGED[name](OURS, daysAgo(days));
        await ADD_AGED[name](OTHERS, daysAgo(days));
      }
      const before = await measure(name);

      const preview = await prunable(name).preview(set);
      await prunable(name).prune(set);

      const after = await measure(name);
      expect(preview.count).toBe(leaving);
      expect((before?.bytes ?? 0) - (after?.bytes ?? 0)).toBe(preview.bytes);
      expect(deleted.bytes).toBe(preview.bytes);
      expect(deleted.count > 0).toBe(preview.count > 0);
      await expect(prunable(name).preview(set)).resolves.toMatchObject({
        bytes: 0,
        count: 0,
      });
    },
  );

  it.each([
    "documents",
    "comments",
    "frictions",
    "skill-uses",
    "load",
  ] as const)(
    "drops its oldest rows until it is under its size: %s",
    async (name) => {
      for (const days of [3, 0, 1, 2]) {
        await ADD_AGED[name](OURS, daysAgo(days));
      }
      const before = await measure(name);
      const set = limits({ maxBytes: ((before?.bytes ?? 0) / 4) * 2 + 1 });

      const preview = await prunable(name).preview(set);
      await prunable(name).prune(set);

      expect(preview.count).toBe(2);
      await expect(measure(name)).resolves.toEqual({
        bytes: (before?.bytes ?? 0) / 2,
        count: 2,
      });
      await expect(
        prunable(name).preview(limits({ maxAgeDays: 1 })),
      ).resolves.toMatchObject({ count: 0 });
    },
  );

  it("announces a thread without a live comment, which leaves like any other", async () => {
    const thread = await addThread(OURS, daysAgo(90));
    await addComment(thread, { at: daysAgo(90), deletedAt: daysAgo(89) });
    const set = limits({ maxAgeDays: 30 });

    await expect(prunable("comments").preview(set)).resolves.toMatchObject({
      count: 1,
    });
    await prunable("comments").prune(set);
    await expect(prunable("comments").preview(set)).resolves.toMatchObject({
      count: 0,
    });
  });

  it.each([
    "documents",
    "comments",
    "frictions",
    "skill-uses",
    "load",
    "replaced-documents",
  ] as const)(
    "counts what an archived task leaves out of the size of the rest: %s",
    async (name) => {
      await ADD_AGED[name](OURS, daysAgo(1));
      const one = await measure(name);

      const archivedBefore = daysAgo(1);
      await archive("task-2");
      await expect(
        prunable(name).preview(
          limits({ maxBytes: one?.bytes ?? 0, archivedBefore }),
        ),
      ).resolves.toEqual({ bytes: 0, count: 0 });
      await archive("task-1");
      await expect(
        prunable(name).preview(
          limits({ maxBytes: 10 * (one?.bytes ?? 0), archivedBefore }),
        ),
      ).resolves.toEqual(one);
    },
  );

  it("says how much of the conversations it deletes exists nowhere else", async () => {
    const moved = await addCopy({ updatedAt: daysAgo(90), sizes: [100, 100] });
    await addCopy({ updatedAt: daysAgo(90), sizes: [50] });
    await addCopy({ sizes: [400] });
    await db
      .updateTable("conversation_copy")
      .set({ moved_at: NOW })
      .where("id", "=", moved)
      .execute();

    await expect(
      prunable("conversations").preview(limits({ maxAgeDays: 30 })),
    ).resolves.toEqual({ bytes: 250, count: 2, heldBytes: 200 });
  });

  it("keeps the recent conversations of open tasks when an archived one leaves", async () => {
    await archive("task-2");
    const archived = await addCopy({ sizes: [100, 100] });
    await db
      .updateTable("conversation_copy")
      .set({ task_id: "task-2" })
      .where("id", "=", archived)
      .execute();
    const open = await addCopy({ updatedAt: daysAgo(2), sizes: [100, 100] });
    const set = limits({ maxBytes: 200, archivedBefore: daysAgo(1) });

    await expect(prunable("conversations").preview(set)).resolves.toMatchObject(
      {
        bytes: 200,
        count: 1,
      },
    );
    await prunable("conversations").prune(set);

    await expect(copyOf(open)).resolves.toMatchObject({ pruned_chunks: 0 });
    await expect(copyOf(archived)).resolves.toMatchObject({ stored_bytes: 0 });
  });

  it.each(STORED_KINDS)(
    "keeps what a task holds when it is unarchived during the prune: %s",
    async (name) => {
      await ADD_AGED[name](OURS, daysAgo(2));
      await archive("task-1");
      const before = await measure(name);
      const found = Promise.withResolvers<void>();
      const read = Promise.withResolvers<void>();
      const unarchived = db.transaction().execute(async (trx) => {
        await trx.updateTable("task").set({ archived_at: null }).execute();
        found.resolve();
        await read.promise;
      });
      await found.promise;

      const pruned = prunable(name).prune(
        limits({ archivedBefore: daysAgo(1) }),
      );
      await untilOneWaits();
      read.resolve();
      await Promise.all([unarchived, pruned]);

      await expect(measure(name)).resolves.toEqual(before);
    },
  );

  it.each(STORED_KINDS)(
    "deletes only under the rules it was asked with: %s",
    async (name) => {
      await ADD_AGED[name](OURS, daysAgo(2));
      await archive("task-1");
      const before = await measure(name);
      await sql`insert into storage_policy
        (org_id, kind, keep, revision, updated_at)
        values (${OURS}, ${name}, true, 2, ${NOW})`.execute(db);
      await sql`insert into storage_limit (org_id, revision, updated_at, updated_by)
        values (${OURS}, 5, ${NOW}, 'member-alex')`.execute(db);
      const grant = {
        organizationId: OURS,
        kind: name,
        policyRevision: 2,
        limitRevision: 5,
      };
      const leaves = limits({ maxAgeDays: 1, archivedBefore: daysAgo(1) });

      await prunable(name).prune({
        ...leaves,
        grant: { ...grant, policyRevision: 1 },
      });
      await prunable(name).prune({
        ...leaves,
        grant: { ...grant, limitRevision: 4 },
      });
      await sql`insert into storage_hold (org_id, mark, held_until)
        values (${OURS}, 1, now() + interval '1 day')`.execute(db);
      await prunable(name).prune({ ...leaves, grant });
      await expect(measure(name)).resolves.toEqual(before);

      await sql`update storage_hold set held_until = null`.execute(db);
      await prunable(name).prune({ ...leaves, grant });
      await expect(measure(name)).resolves.toMatchObject({ bytes: 0 });
    },
  );

  it("keeps another organisation's rows", async () => {
    await addFriction(OTHERS);
    await addUse(OTHERS);
    const copy = await addCopy({ orgId: OTHERS, sizes: [400] });

    for (const name of ["frictions", "skill-uses", "conversations"] as const) {
      await prunable(name).prune(limits({ keep: false }));
    }

    for (const table of ["friction", "skill_use"] as const) {
      await expect(
        db.selectFrom(table).select("id").execute(),
      ).resolves.toHaveLength(1);
    }
    expect(blobs.keys()).toEqual([blobOf(copy, { seq: 0, orgId: OTHERS })]);
  });

  it("takes the flow step starts away with the skill uses, by age and by Keep off", async () => {
    for (const days of [0, 31]) {
      await addStepStart(OURS, daysAgo(days));
    }
    await addStepStart(OTHERS, daysAgo(31));

    const aged = await prunable("skill-uses").preview(
      limits({ maxAgeDays: 30 }),
    );
    await prunable("skill-uses").prune(limits({ maxAgeDays: 30 }));
    const left = await measure("skill-uses");
    await prunable("skill-uses").prune(limits({ keep: false }));

    expect(aged.count).toBe(1);
    expect(left?.count).toBe(1);
    await expect(measure("skill-uses")).resolves.toEqual({
      bytes: 0,
      count: 0,
    });
    await expect(
      db.selectFrom("flow_step_start").select("org_id").execute(),
    ).resolves.toEqual([{ org_id: OTHERS }]);
  });

  it("keeps the skill uses and the flow step starts under one size together, the oldest of both leaving first", async () => {
    await addUse(OURS, daysAgo(1));
    await addStepStart(OURS, daysAgo(0));
    const newest = await measure("skill-uses");
    await addUse(OURS, daysAgo(3));
    await addStepStart(OURS, daysAgo(2));
    const set = limits({ maxBytes: newest?.bytes ?? 0 });

    const preview = await prunable("skill-uses").preview(set);
    await prunable("skill-uses").prune(set);

    expect(preview.count).toBe(2);
    await expect(measure("skill-uses")).resolves.toEqual(newest);
    await expect(
      db.selectFrom("skill_use").select("at").execute(),
    ).resolves.toEqual([{ at: daysAgo(1) }]);
  });

  it("deletes from both tables what one count over both said would leave, a skill use leaving before an older flow step start", async () => {
    await addStepStart(OURS, daysAgo(0));
    const newest = await measure("skill-uses");
    await addUse(OURS, daysAgo(1));
    const withUse = await measure("skill-uses");
    await addStepStart(OURS, daysAgo(2));
    const all = await measure("skill-uses");
    const newestBytes = newest?.bytes ?? 0;
    const useBytes = (withUse?.bytes ?? 0) - newestBytes;
    const oldestBytes = (all?.bytes ?? 0) - (withUse?.bytes ?? 0);
    expect(oldestBytes).toBeLessThan(useBytes);
    const set = limits({ maxBytes: newestBytes + oldestBytes });

    const preview = await prunable("skill-uses").preview(set);
    await prunable("skill-uses").prune(set);

    expect(preview).toEqual({ bytes: useBytes + oldestBytes, count: 2 });
    await expect(measure("skill-uses")).resolves.toEqual(newest);
    await expect(
      db.selectFrom("flow_step_start").select("at").execute(),
    ).resolves.toEqual([{ at: daysAgo(0) }]);
  });

  it("deletes what the count said would leave when a skill use and a flow step start share their date", async () => {
    await addStepStart(OURS, daysAgo(0));
    const newest = await measure("skill-uses");
    await addUse(OURS, daysAgo(1));
    const withUse = await measure("skill-uses");
    await addStepStart(OURS, daysAgo(1));
    const all = await measure("skill-uses");
    const useBytes = (withUse?.bytes ?? 0) - (newest?.bytes ?? 0);
    const set = limits({ maxBytes: (newest?.bytes ?? 0) + useBytes });

    const preview = await prunable("skill-uses").preview(set);
    await prunable("skill-uses").prune(set);
    const left = await measure("skill-uses");

    expect(preview).toEqual({
      bytes: (all?.bytes ?? 0) - (left?.bytes ?? 0),
      count: (all?.count ?? 0) - (left?.count ?? 0),
    });
    expect(preview.count).toBe(1);
    await expect(
      db.selectFrom("flow_step_start").select("at").execute(),
    ).resolves.toEqual([{ at: daysAgo(0) }]);
    await expect(
      db.selectFrom("skill_use").select("at").execute(),
    ).resolves.toEqual([{ at: daysAgo(1) }]);
  });

  it("removes more rows than one delete takes", async () => {
    await addFriction(OURS);
    await sql`
      insert into friction
      select (substr(md5(n::text), 1, 8) || '-0000-7000-8000-000000000000')::uuid,
        member_id, org_id, task_id, session_id, repo_name, repo_remote,
        sentence, model, claude_code_version, reported_at, received_at
      from friction, generate_series(1, 5500) n
      on conflict do nothing`.execute(db);

    await prunable("frictions").prune(limits({ keep: false }));

    await expect(measure("frictions")).resolves.toEqual({ bytes: 0, count: 0 });
  });

  it("works out once which rows leave, however many deletes it takes, and keeps the rest", async () => {
    await addFriction(OURS, { at: daysAgo(40) });
    await sql`
      insert into friction
      select (substr(md5(n::text), 1, 8) || '-0000-7000-8000-000000000000')::uuid,
        member_id, org_id, task_id, session_id, repo_name, repo_remote,
        sentence, model, claude_code_version, reported_at, received_at
      from friction, generate_series(1, 12000) n
      on conflict do nothing`.execute(db);
    await addFriction(OURS, { at: daysAgo(1) });
    const statements: string[] = [];
    const logged = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: container.getConnectionUri() }),
      }),
      log: (event) => {
        statements.push(event.query.sql);
      },
    });

    try {
      await deleteLeavingRows(logged, {
        rows: { table: "friction", date: "reported_at", organizationId: OURS },
        limits: limits({ maxAgeDays: 30 }),
        now: NOW,
        onDeleted: () => undefined,
      });
    } finally {
      await logged.destroy();
    }

    expect(
      statements.filter((statement) => statement.includes("row_number()")),
    ).toHaveLength(1);
    await expect(
      db.selectFrom("friction").select("reported_at").execute(),
    ).resolves.toEqual([{ reported_at: daysAgo(1) }]);
  });

  it("trims the oldest conversation from its start, keeping its counters, and leaves the newer ones", async () => {
    const newer = await addCopy({ sizes: [100, 100] });
    const oldest = await addCopy({
      updatedAt: daysAgo(2),
      sizes: [100, 100, 100],
    });
    const set = limits({ maxBytes: 350 });

    await expect(prunable("conversations").preview(set)).resolves.toMatchObject(
      {
        bytes: 200,
        count: 1,
      },
    );
    await prunable("conversations").prune(set);

    await expect(copyOf(oldest)).resolves.toEqual({
      chunks: 3,
      raw_bytes: 3_000,
      stored_bytes: 100,
      pruned_chunks: 2,
    });
    await expect(copyOf(newer)).resolves.toMatchObject({ pruned_chunks: 0 });
    expect(blobs.keys().toSorted()).toEqual(
      [
        blobOf(oldest, { seq: 2 }),
        blobOf(newer, { seq: 0 }),
        blobOf(newer, { seq: 1 }),
      ].toSorted(),
    );
  });

  it("dates the files beside a conversation by the conversation, and counts them in its size", async () => {
    const live = await addCopy({ sizes: [100] });
    const beside = await addCopy({
      sizes: [40],
      sideOf: live,
      updatedAt: daysAgo(90),
    });
    const old = await addCopy({ sizes: [100], updatedAt: daysAgo(60) });
    await addCopy({ sizes: [40], sideOf: old });
    const set = limits({ maxAgeDays: 30 });

    await expect(measure("conversations")).resolves.toEqual({
      bytes: 280,
      count: 2,
      heldBytes: 0,
    });
    await expect(prunable("conversations").preview(set)).resolves.toEqual({
      bytes: 140,
      count: 1,
      heldBytes: 0,
    });
    await prunable("conversations").prune(set);
    expect(await copyOf(live)).toMatchObject({ stored_bytes: 100 });
    expect(await copyOf(beside)).toMatchObject({ stored_bytes: 40 });
    expect(await copyOf(old)).toMatchObject({ stored_bytes: 0 });
  });

  it("removes the files beside a conversation before the conversation itself", async () => {
    const main = await addCopy({ sizes: [100] });
    const beside = await addCopy({ sizes: [100], sideOf: main });

    await prunable("conversations").prune(limits({ maxBytes: 150 }));

    expect(await copyOf(main)).toMatchObject({ stored_bytes: 100 });
    expect(await copyOf(beside)).toMatchObject({ stored_bytes: 0 });
  });

  it("empties whole conversations before it trims the next one", async () => {
    const copies = [];
    for (const days of [3, 2, 1]) {
      copies.push(
        await addCopy({ updatedAt: daysAgo(days), sizes: [100, 100] }),
      );
    }
    const set = limits({ maxBytes: 300 });

    await expect(prunable("conversations").preview(set)).resolves.toMatchObject(
      {
        bytes: 300,
        count: 2,
      },
    );
    await prunable("conversations").prune(set);

    const pruned = await Promise.all(copies.map(copyOf));
    expect(pruned).toMatchObject([
      { pruned_chunks: 2, stored_bytes: 0 },
      { pruned_chunks: 1, stored_bytes: 100 },
      { pruned_chunks: 0, stored_bytes: 200 },
    ]);
  });

  it("asks nothing more of the blob store once the folder of an emptied conversation is erased", async () => {
    const erasing = vi.spyOn(blobs, "deletePrefix");
    await addCopy({ sizes: [100] });
    await addCopy({ sizes: [100] });
    erasing.mockRejectedValueOnce(new Error("the bucket stopped answering"));

    await expect(
      prunable("conversations").prune(limits({ keep: false })),
    ).rejects.toThrow("could not be erased");
    expect(erasing).toHaveBeenCalledTimes(2);
    await prunable("conversations").prune(limits({ keep: false }));
    expect(erasing).toHaveBeenCalledTimes(3);
    await prunable("conversations").prune(limits({ keep: false }));
    expect(erasing).toHaveBeenCalledTimes(3);
    erasing.mockRestore();
  });

  it("erases at its next pass the folder a stop left behind", async () => {
    const copy = await addCopy({ sizes: [100] });
    await prunable("conversations").prune(limits({ keep: false }));
    await db
      .updateTable("conversation_copy")
      .set({ erased_at: null })
      .execute();
    await blobs.put({
      key: blobOf(copy, { seq: 0 }),
      bytes: new Uint8Array(100),
    });

    await prunable("conversations").prune(limits({ keep: false }));

    expect(blobs.keys()).toEqual([]);
  });

  it("leaves the folder of a conversation that received a chunk since it was emptied", async () => {
    const copies: string[] = [];
    for (let copy = 0; copy < 6; copy += 1) {
      copies.push(await addCopy({ sizes: [100] }));
    }
    await prunable("conversations").prune(limits({ keep: false }));
    await db
      .updateTable("conversation_copy")
      .set({ erased_at: null })
      .execute();
    for (const copy of copies) {
      await blobs.put({
        key: blobOf(copy, { seq: 0 }),
        bytes: new Uint8Array(100),
      });
    }
    const erase = blobs.deletePrefix.bind(blobs);
    const kept: string[] = [];
    const erasing = vi
      .spyOn(blobs, "deletePrefix")
      .mockImplementationOnce(async (prefix) => {
        const { rows } = await sql<{ id: string }>`
          update conversation_copy set stored_bytes = 100
          where id = (
            select id from conversation_copy where erased_at is null
            limit 1 for update skip locked
          )
          returning id`.execute(db);
        kept.push(...rows.map(({ id }) => blobOf(id, { seq: 0 })));
        await erase(prefix);
      });

    await prunable("conversations").prune(limits({ keep: true }));
    erasing.mockRestore();

    expect(kept).toHaveLength(1);
    expect(blobs.keys()).toEqual(kept);
  });

  it("prunes conversations to a limit no integer can hold", async () => {
    const oldest = await addCopy({
      updatedAt: daysAgo(2),
      sizes: [2_000_000_000],
    });
    const newer = await addCopy({ sizes: [2_000_000_000] });
    const newest = await addCopy({ sizes: [2_000_000_000] });

    await prunable("conversations").prune(limits({ maxBytes: 4_000_000_000 }));

    await expect(copyOf(oldest)).resolves.toMatchObject({ stored_bytes: 0 });
    for (const kept of [newer, newest]) {
      await expect(copyOf(kept)).resolves.toMatchObject({
        stored_bytes: 2_000_000_000,
      });
    }
  });

  describe("when it chose what leaves before it deletes it", () => {
    it("keeps a conversation that received a chunk meanwhile", async () => {
      const copy = await addCopy({ updatedAt: daysAgo(9), sizes: [100] });
      const other = await addCopy({ updatedAt: daysAgo(9), sizes: [100] });

      await pruneAfter(limits({ maxAgeDays: 3 }), () =>
        db
          .updateTable("conversation_copy")
          .set({ updated_at: NOW })
          .where("id", "=", copy)
          .execute(),
      );

      await expect(copyOf(copy)).resolves.toMatchObject({ stored_bytes: 100 });
      await expect(copyOf(other)).resolves.toMatchObject({ stored_bytes: 0 });
    });

    it("deletes nothing for a size the conversations are back under", async () => {
      const oldest = await addCopy({ updatedAt: daysAgo(2), sizes: [100] });
      const newer = await addCopy({ sizes: [100] });

      await pruneAfter(limits({ maxBytes: 100 }), () =>
        db.deleteFrom("conversation_copy").where("id", "=", newer).execute(),
      );

      await expect(copyOf(oldest)).resolves.toMatchObject({
        stored_bytes: 100,
      });
    });

    it("keeps what a task taken out of the archive meanwhile holds", async () => {
      const copy = await addCopy({ sizes: [100] });
      await archive("task-1");
      const inForce = limits({ archivedBefore: daysAgo(1) });

      await pruneAfter(inForce, () =>
        db.updateTable("task").set({ archived_at: null }).execute(),
      );

      await expect(copyOf(copy)).resolves.toMatchObject({ stored_bytes: 100 });
      await archive("task-1");
      await prunable("conversations").prune(inForce);
      await expect(copyOf(copy)).resolves.toMatchObject({ stored_bytes: 0 });
    });
  });

  it("goes on after a stop in the middle, from what is left", async () => {
    const copy = await addCopy({ updatedAt: daysAgo(2), sizes: [100] });
    await addCopy({ sizes: [100] });
    const failing = vi
      .spyOn(blobs, "deletePrefix")
      .mockRejectedValueOnce(new Error("the server stops"));

    await expect(
      prunable("conversations").prune(limits({ keep: false })),
    ).rejects.toThrow("could not be erased");
    expect(blobs.keys()).toHaveLength(1);
    await prunable("conversations").prune(limits({ keep: false }));
    failing.mockRestore();

    expect(blobs.keys()).toEqual([]);
    await expect(copyOf(copy)).resolves.toMatchObject({ stored_bytes: 0 });
  });
});

describe("the stored kinds", () => {
  it("are registered by the module that owns each", () => {
    expect([...kinds.keys()].toSorted()).toEqual([...STORED_KINDS].toSorted());
  });

  it.each(STORED_KINDS)(
    "measure nothing when there are no %s",
    async (name) => {
      await expect(measure(name)).resolves.toEqual({
        bytes: 0,
        count: 0,
        ...(name === "conversations" ? { heldBytes: 0 } : {}),
      });
    },
  );

  it("measure the conversations at their size on the server", async () => {
    await addConversation(OURS);
    await addConversation(OURS);
    await addConversation(OTHERS);

    await expect(measure("conversations")).resolves.toEqual({
      bytes: 2_000,
      count: 2,
      heldBytes: 0,
    });
  });

  it.each(STORED_KINDS)(
    "share out all they measure between members and tasks: %s",
    async (name) => {
      await ADD_AGED[name](OURS, NOW);
      await ADD_AGED[name](OURS, NOW);
      await ADD_AGED[name](OTHERS, NOW);

      const measured = await measure(name);

      await expect(prunable(name).shares()).resolves.toEqual([
        {
          memberId: "member-alex",
          taskId: "task-1",
          bytes: measured?.bytes,
          count: measured?.count,
        },
      ]);
    },
  );

  it("measure what no policy deletes, without reading its rows", async () => {
    expect([...fixed.keys()].toSorted()).toEqual(["automations", "tasks"]);

    await expect(fixed.get("tasks")?.measure()).resolves.toMatchObject({
      bytes: expect.any(Number),
      count: 1,
    });
    await expect(fixed.get("automations")?.measure()).resolves.toMatchObject({
      count: 0,
    });
  });

  it("know which tasks are archived, and of which repository", async () => {
    await archive("task-1");

    await expect(tasks.find(["task-1", "gone"])).resolves.toEqual([
      { id: "task-1", repoName: "shop", archivedAt: daysAgo(3) },
    ]);
  });

  it("measure a content several live documents share once", async () => {
    await addDocument({ hash: "a", size: 100 });
    await addDocument({ hash: "a", size: 100 });
    await addDocument({ hash: "b", size: 30 });
    await addDocument({ hash: "c", size: 500, deletedAt: NOW });
    await addDocument({ hash: "d", size: 700, orgId: OTHERS });

    await expect(measure("documents")).resolves.toEqual({
      bytes: 130,
      count: 3,
    });
  });

  it("measure the live comments with their threads", async () => {
    const thread = await addThread(OURS);
    const empty = await measure("comments");
    await addComment(thread);
    const one = await measure("comments");
    await addComment(thread);
    await addComment(thread, { deletedAt: NOW });
    await addComment(await addThread(OTHERS), { orgId: OTHERS });

    expect(empty?.count).toBe(0);
    expect(empty?.bytes).toBeGreaterThan(100);
    const added = (one?.bytes ?? 0) - (empty?.bytes ?? 0);
    expect(added).toBeGreaterThan(100);
    await expect(measure("comments")).resolves.toEqual({
      bytes: (one?.bytes ?? 0) + added,
      count: 2,
    });
  });

  it("measure the frictions by the size of their rows", async () => {
    await addFriction(OURS);
    await addFriction(OURS, { sentence: LONG });
    await addFriction(OTHERS);

    const size = await measure("frictions");
    expect(size?.count).toBe(2);
    expect(size?.bytes).toBeGreaterThan(5_000);
  });

  it("measure the skill uses by the size of their rows", async () => {
    await addUse(OURS);
    const one = await measure("skill-uses");
    await addUse(OURS);
    await addUse(OTHERS);

    expect(one?.bytes).toBeGreaterThan(100);
    await expect(measure("skill-uses")).resolves.toEqual({
      bytes: 2 * (one?.bytes ?? 0),
      count: 2,
    });
  });

  it("measure the load history by the size of its rows", async () => {
    await addLoadHour();
    const one = await measure("load");
    await addLoadHour();

    expect(one?.bytes).toBeGreaterThan(100);
    await expect(measure("load")).resolves.toEqual({
      bytes: 2 * (one?.bytes ?? 0),
      count: 2,
    });
  });
});
