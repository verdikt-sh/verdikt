import { createHash, randomBytes, randomUUIDv7 } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { gzipSync } from "node:zlib";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import {
  CONVERSATION_COPY_LARGEST_BYTES,
  CONVERSATION_SIDE_FILES_LARGEST_BYTES,
} from "@repo/server-contract/conversations.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { BlobInput } from "~/blob-store/adapters/blob-store/blob-store.port";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { ConversationRoomService } from "~/conversations/conversation-room.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import type {
  LockedCopy,
  OwnCopy,
} from "~/conversations/database/conversation-copy.repository.port";
import { ConversationPruningRepository } from "~/conversations/database/conversation-pruning.repository";
import type { ConversationsTables } from "~/conversations/database/conversations.tables";
import {
  chunkKeyOf,
  copyFolderOf,
} from "~/conversations/domain/conversation-copy/chunk-key";
import {
  ConversationConflictException,
  ConversationHashMismatchException,
  ConversationStoreFullException,
  ConversationTooLargeException,
} from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";
import type { PolicyInForce } from "~/storage/storage.service";

import {
  AppendConversationChunkCommand,
  type AppendConversationChunkProps,
} from "./append-conversation-chunk.command";
import { AppendConversationChunkCommandHandler } from "./append-conversation-chunk.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const OTHER_ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000002";
const COPY = "0195f0c4-5b7a-7000-8000-0000000000c1";
const OTHER_COPY = "0195f0c4-5b7a-7000-8000-0000000000c2";
const FOREIGN_COPY = "0195f0c4-5b7a-7000-8000-0000000000c3";
const AT = new Date("2026-11-26T10:00:00.000Z");
const MIB = 1024 * 1024;

const NAMES = {
  conversationId: "conversation-1",
  sessionId: "session-1",
  taskId: "task-1",
};

let container: StartedPostgreSqlContainer;
let db: Kysely<ConversationsTables>;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<ConversationsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
});

afterEach(async () => {
  warnings = [];
  await sql`delete from conversation_copy`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function command(
  raw: Uint8Array,
  overrides: Partial<AppendConversationChunkProps> = {},
): AppendConversationChunkCommand {
  return new AppendConversationChunkCommand({
    memberId: "member-1",
    copyId: COPY,
    of: NAMES,
    seq: 0,
    start: 0,
    hash: sha256(raw),
    gzipped: new Uint8Array(gzipSync(raw)),
    ...overrides,
  });
}

const UNLIMITED: PolicyInForce = {
  keep: true,
  maxBytes: null,
  confirmed: false,
  grant: null,
};

let warnings: string[] = [];

function handlerOver(
  blobs: InMemoryBlobStoreAdapter,
  {
    repository = new ConversationCopyRepository(db),
    ...policy
  }: Partial<PolicyInForce> & { repository?: ConversationCopyRepository } = {},
): AppendConversationChunkCommandHandler {
  const accounts = {
    organizationId: () => ORGANIZATION,
  } as unknown as AccountsService;
  const clock = new ClockService(new FakeClockAdapter());
  const store = new BlobStoreService(blobs);
  const logger = {
    info: () => undefined,
    warn: (message: string) => warnings.push(message),
  };
  const pruning = new ConversationPruningService(
    new ConversationPruningRepository(db),
    store,
    accounts,
    clock,
  );
  return new AppendConversationChunkCommandHandler(
    store,
    repository,
    new ChunkDomainService(),
    accounts,
    clock,
    { policyOf: () => Promise.resolve({ ...UNLIMITED, ...policy }) },
    pruning,
    new ConversationRoomService(pruning, logger),
    logger,
  );
}

async function keepChunks(
  blobs: InMemoryBlobStoreAdapter,
  { copyId, updatedAt }: { copyId: string; updatedAt: Date },
): Promise<void> {
  const handler = handlerOver(blobs);
  for (const seq of [0, 1, 2]) {
    await handler.execute(nth(seq, { copyId }));
  }
  await db
    .updateTable("conversation_copy")
    .set({ updated_at: updatedAt })
    .where("id", "=", copyId)
    .execute();
}

async function storedBytes(): Promise<number> {
  const rows = await db
    .selectFrom("conversation_copy")
    .select("stored_bytes")
    .execute();
  return rows.reduce((total, row) => total + row.stored_bytes, 0);
}

async function prunedChunks(copyId: string): Promise<number | undefined> {
  const row = await db
    .selectFrom("conversation_copy")
    .select("pruned_chunks")
    .where("id", "=", copyId)
    .executeTakeFirst();
  return row?.pruned_chunks;
}

class UnwritableBlobStore extends InMemoryBlobStoreAdapter {
  public override put(): Promise<void> {
    return Promise.reject(new Error("the disk is gone"));
  }
}

function nth(
  seq: number,
  overrides: Partial<AppendConversationChunkProps> = {},
): AppendConversationChunkCommand {
  const raw = new TextEncoder().encode(`{"turn":${seq}}\n`.padEnd(100, " "));
  return command(raw, { seq, start: seq * raw.length, ...overrides });
}

async function seedCopy(row: {
  id: string;
  organizationId: string;
  rawBytes: number;
  storedBytes: number;
}): Promise<void> {
  await db
    .insertInto("conversation_copy")
    .values({
      id: row.id,
      org_id: row.organizationId,
      owner: "member-1",
      task_id: "task-1",
      session_id: "session-1",
      conversation_id: "conversation-1",
      chunks: 1,
      raw_bytes: row.rawBytes,
      stored_bytes: row.storedBytes,
      created_at: AT,
      updated_at: AT,
    })
    .execute();
}

function copies(): Promise<unknown[]> {
  return db
    .selectFrom("conversation_copy")
    .select(["id", "chunks", "raw_bytes"])
    .orderBy("id")
    .execute();
}

function listed(): Promise<OwnCopy[]> {
  return new ConversationCopyRepository(db).listOwn({
    organizationId: ORGANIZATION,
    owner: "member-1",
    sessionIds: ["session-1"],
    before: null,
    limit: 10,
  });
}

const LINES = new TextEncoder().encode(
  '{"type":"user"}\n{"type":"assistant"}\n',
);

describe("AppendConversationChunkCommandHandler", () => {
  it("keeps the gzip it was sent under the copy's folder, once its bytes have the hash they were sent under", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const sent = command(LINES);

    await expect(handlerOver(blobs).execute(sent)).resolves.toEqual({
      stored: true,
    });

    expect(blobs.keys()).toEqual([
      `conversations/${ORGANIZATION}/${COPY}/0_${sha256(LINES)}`,
    ]);
    expect(await blobs.get(blobs.keys()[0] ?? "")).toEqual(sent.props.gzipped);
  });

  it("refuses bytes that do not have the hash they were sent under, keeping nothing", async () => {
    const blobs = new InMemoryBlobStoreAdapter();

    await expect(
      handlerOver(blobs).execute(command(LINES, { hash: "0".repeat(64) })),
    ).rejects.toThrow(ConversationHashMismatchException);
    expect(blobs.keys()).toEqual([]);
  });

  it("refuses a body that is not gzip as bytes that do not match their hash", async () => {
    const blobs = new InMemoryBlobStoreAdapter();

    await expect(
      handlerOver(blobs).execute(command(LINES, { gzipped: LINES })),
    ).rejects.toThrow(ConversationHashMismatchException);
    expect(blobs.keys()).toEqual([]);
  });

  it("refuses a body that unzips past 1 MiB without unzipping it whole", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const big = new Uint8Array(64 * MIB);

    await expect(handlerOver(blobs).execute(command(big))).rejects.toThrow(
      ConversationTooLargeException,
    );
    expect(blobs.keys()).toEqual([]);
  });

  it("takes a chunk of exactly 1 MiB", async () => {
    const blobs = new InMemoryBlobStoreAdapter();

    await expect(
      handlerOver(blobs).execute(command(new Uint8Array(randomBytes(MIB)))),
    ).resolves.toEqual({ stored: true });
  });

  it("answers a chunk sent again as stored, keeping one blob and one row", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(command(LINES));

    await expect(handler.execute(command(LINES))).resolves.toEqual({
      stored: true,
    });

    expect(blobs.keys()).toHaveLength(1);
    expect(await copies()).toEqual([
      { id: COPY, chunks: 1, raw_bytes: LINES.length },
    ]);
  });

  it("records a chunk whose blob a cut-off attempt already wrote", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const sent = command(LINES);
    await blobs.put({
      key: `conversations/${ORGANIZATION}/${COPY}/0_${sha256(LINES)}`,
      bytes: sent.props.gzipped,
    });

    await expect(handlerOver(blobs).execute(sent)).resolves.toEqual({
      stored: true,
    });

    const kept = await db
      .selectFrom("conversation_copy")
      .select(["owner", "chunks", "raw_bytes", "stored_bytes"])
      .execute();
    expect(kept).toEqual([
      {
        owner: "member-1",
        chunks: 1,
        raw_bytes: LINES.length,
        stored_bytes: sent.props.gzipped.length,
      },
    ]);
  });

  it("opens a copy with chunk 0 and appends each chunk that follows, keeping each once", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);

    for (const seq of [0, 1, 2]) {
      await expect(handler.execute(nth(seq))).resolves.toEqual({
        stored: true,
      });
    }

    expect(blobs.keys()).toHaveLength(3);
    expect(await copies()).toEqual([{ id: COPY, chunks: 3, raw_bytes: 300 }]);
    await expect(
      db
        .selectFrom("conversation_chunk")
        .select(["seq", "start", "raw_size"])
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual(
      [0, 1, 2].map((seq) => ({ seq, start: seq * 100, raw_size: 100 })),
    );
  });

  it("refuses a gap, a wrong start, other bytes under a held number, and another member's copy, keeping nothing", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));

    for (const refused of [
      nth(2),
      nth(1, { start: 99 }),
      command(LINES),
      nth(1, { memberId: "member-2" }),
      nth(1, { copyId: OTHER_COPY }),
    ]) {
      await expect(handler.execute(refused)).rejects.toThrow(
        ConversationConflictException,
      );
    }

    expect(blobs.keys()).toHaveLength(1);
    expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
  });

  it("refuses a chunk that takes the conversation past 256 MiB, keeping nothing", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const nearlyFull = CONVERSATION_COPY_LARGEST_BYTES - 10;
    await seedCopy({
      id: COPY,
      organizationId: ORGANIZATION,
      rawBytes: nearlyFull,
      storedBytes: 0,
    });

    await expect(
      handlerOver(blobs).execute(
        command(new Uint8Array(11), { seq: 1, start: nearlyFull }),
      ),
    ).rejects.toThrow(ConversationTooLargeException);
    expect(blobs.keys()).toEqual([]);
  });

  it("stores a chunk past the first limit of the server, then removes only as much as what arrived", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    await keepChunks(blobs, { copyId: OTHER_COPY, updatedAt: AT });
    await seedCopy({
      id: FOREIGN_COPY,
      organizationId: OTHER_ORGANIZATION,
      rawBytes: 1,
      storedBytes: 5_000_000,
    });

    await expect(
      handlerOver(blobs, { maxBytes: 1 }).execute(nth(0)),
    ).resolves.toEqual({ stored: true });

    await expect(prunedChunks(OTHER_COPY)).resolves.toBe(1);
    await expect(prunedChunks(COPY)).resolves.toBe(0);
    await expect(prunedChunks(FOREIGN_COPY)).resolves.toBe(0);
    expect(blobs.keys()).toHaveLength(3);
  });

  it("removes nothing while the organization is under its limit", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    await keepChunks(blobs, { copyId: OTHER_COPY, updatedAt: AT });
    const arriving = nth(0);
    const maxBytes = (await storedBytes()) + arriving.props.gzipped.length;

    await handlerOver(blobs, { maxBytes, confirmed: true }).execute(arriving);

    expect(blobs.keys()).toHaveLength(4);
  });

  it("removes the oldest until it is under a confirmed limit, the conversation being received last", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    await keepChunks(blobs, { copyId: COPY, updatedAt: new Date(0) });
    await keepChunks(blobs, { copyId: OTHER_COPY, updatedAt: AT });
    const arriving = nth(3);
    const size = arriving.props.gzipped.length;

    await handlerOver(blobs, {
      maxBytes: 2 * size + 10,
      confirmed: true,
    }).execute(arriving);

    await expect(prunedChunks(OTHER_COPY)).resolves.toBe(3);
    await expect(prunedChunks(COPY)).resolves.toBe(2);
    expect(blobs.keys().toSorted()).toEqual([
      expect.stringContaining(`${COPY}/2_`),
      expect.stringContaining(`${COPY}/3_`),
    ]);
  });

  it("stores the next chunk of a pruned conversation, and a pruned chunk sent again is already stored", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    await keepChunks(blobs, { copyId: COPY, updatedAt: AT });
    const handler = handlerOver(blobs, { maxBytes: 1, confirmed: true });

    await handler.execute(nth(3));
    await expect(prunedChunks(COPY)).resolves.toBe(4);
    for (const chunk of [nth(1), nth(3)]) {
      await expect(handler.execute(chunk)).resolves.toEqual({ stored: true });
    }
    await expect(handlerOver(blobs).execute(nth(4))).resolves.toEqual({
      stored: true,
    });

    expect(blobs.keys()).toEqual([expect.stringContaining(`${COPY}/4_`)]);
    expect(await copies()).toEqual([{ id: COPY, chunks: 5, raw_bytes: 500 }]);
  });

  it("accepts chunks without writing anything when the organization does not keep conversations", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs, { keep: false });

    for (const seq of [0, 1, 1]) {
      await expect(handler.execute(nth(seq))).resolves.toEqual({
        stored: true,
      });
    }

    expect(blobs.keys()).toEqual([]);
    await expect(
      db.selectFrom("conversation_chunk").selectAll().execute(),
    ).resolves.toEqual([]);
    await expect(storedBytes()).resolves.toBe(0);
    expect(await copies()).toEqual([{ id: COPY, chunks: 2, raw_bytes: 200 }]);
    await expect(handlerOver(blobs).execute(nth(2))).resolves.toEqual({
      stored: true,
    });
    expect(blobs.keys()).toHaveLength(1);
  });

  it("refuses a chunk as full only when the disk has no room for it", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const size = nth(0).props.gzipped.length;
    blobs.limitTo({ total: 1_000, free: size - 1 });

    await expect(
      handlerOver(blobs, { maxBytes: 1 }).execute(nth(0)),
    ).rejects.toThrow(ConversationStoreFullException);
    expect(await listed()).toEqual([]);

    blobs.limitTo({ total: 1_000, free: size });
    await expect(handlerOver(blobs).execute(nth(0))).resolves.toEqual({
      stored: true,
    });
  });

  it("refuses a chunk as full when the disk runs out of room while it is written", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    vi.spyOn(blobs, "put").mockRejectedValue(
      Object.assign(new Error("no space left on device"), { code: "ENOSPC" }),
    );

    await expect(handlerOver(blobs).execute(nth(0))).rejects.toThrow(
      ConversationStoreFullException,
    );
    expect(await listed()).toEqual([]);
  });

  it("refuses for now, and stores nothing of it, what arrives faster than the oldest can be removed", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const takes = vi
      .spyOn(ConversationRoomService.prototype, "takes")
      .mockResolvedValueOnce(false);
    const handler = handlerOver(blobs, { maxBytes: 100, confirmed: true });

    await expect(handler.execute(nth(0))).rejects.toBeInstanceOf(
      ConversationStoreFullException,
    );
    takes.mockRestore();

    expect(blobs.keys()).toEqual([]);
    await expect(copies()).resolves.toEqual([]);
    await expect(handler.execute(nth(0))).resolves.toEqual({ stored: true });
  });

  it("keeps the chunk it stored when the room could not be made", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    vi.spyOn(blobs, "deletePrefix").mockRejectedValue(
      new Error("the disk is gone"),
    );

    await expect(
      handlerOver(blobs, { maxBytes: 1 }).execute(nth(0)),
    ).resolves.toEqual({ stored: true });

    expect(warnings).toEqual(["the oldest conversations could not be pruned"]);
  });

  it("takes two conversations at once at the limit without waiting on each other forever", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    await keepChunks(blobs, { copyId: FOREIGN_COPY, updatedAt: AT });
    const size = nth(0).props.gzipped.length;
    const handler = handlerOver(blobs, { maxBytes: 4 * size, confirmed: true });

    for (let seq = 0; seq < 20; seq += 1) {
      await expect(
        Promise.all(
          [COPY, OTHER_COPY].map((copyId) =>
            handler.execute(nth(seq, { copyId })),
          ),
        ),
      ).resolves.toEqual([{ stored: true }, { stored: true }]);
    }

    expect(warnings).toEqual([]);
    expect(await storedBytes()).toBeLessThanOrEqual(4 * size + 10);
    expect(
      (await db.selectFrom("conversation_chunk").selectAll().execute()).length,
    ).toBe(blobs.keys().length);
  });

  it("lists no copy when its first chunk could not be stored, and takes that chunk sent again", async () => {
    await expect(
      handlerOver(new UnwritableBlobStore()).execute(command(LINES)),
    ).rejects.toThrow("the disk is gone");

    expect(await listed()).toEqual([]);

    const blobs = new InMemoryBlobStoreAdapter();
    await handlerOver(blobs).execute(command(LINES));
    expect(await listed()).toHaveLength(1);
    expect(blobs.keys()).toHaveLength(1);
  });
});

class SlowBlobStore extends InMemoryBlobStoreAdapter {
  public readonly meanwhile: (() => Promise<unknown>)[] = [];

  public override async put(blob: BlobInput): Promise<void> {
    await super.put(blob);
    await this.meanwhile.shift()?.();
  }
}

function pruningOver(
  blobs: InMemoryBlobStoreAdapter,
): ConversationPruningService {
  return new ConversationPruningService(
    new ConversationPruningRepository(db),
    new BlobStoreService(blobs),
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    new ClockService(new FakeClockAdapter()),
  );
}

function blobOf({ props }: AppendConversationChunkCommand): BlobInput {
  return {
    key: chunkKeyOf({
      organizationId: ORGANIZATION,
      copyId: props.copyId,
      seq: props.seq,
      hash: props.hash,
    }),
    bytes: props.gzipped,
  };
}

async function chunkKeys(): Promise<string[]> {
  const rows = await db
    .selectFrom("conversation_chunk")
    .select(["copy_id", "seq", "hash"])
    .orderBy("copy_id")
    .orderBy("seq")
    .execute();
  return rows.map(({ copy_id, seq, hash }) =>
    chunkKeyOf({ organizationId: ORGANIZATION, copyId: copy_id, seq, hash }),
  );
}

async function expectBlobsToMatchRows(
  blobs: InMemoryBlobStoreAdapter,
): Promise<void> {
  expect(blobs.keys().toSorted()).toEqual((await chunkKeys()).toSorted());
}

function sweepAsTheVersionBefore(
  blobs: InMemoryBlobStoreAdapter,
): Promise<void> {
  return db.transaction().execute(async (trx) => {
    const copy = await trx
      .selectFrom("conversation_copy")
      .select("stored_bytes")
      .where("id", "=", COPY)
      .forUpdate()
      .executeTakeFirst();
    if (copy?.stored_bytes === 0) {
      await blobs.deletePrefix(
        copyFolderOf({ organizationId: ORGANIZATION, copyId: COPY }),
      );
    }
  });
}

const DELETE_ALL = {
  keep: false,
  maxAgeDays: null,
  maxBytes: null,
  archivedBefore: null,
  grant: null,
};

describe("AppendConversationChunkCommandHandler, while the blob store is slow", () => {
  let blobs: SlowBlobStore;

  function deleteTask(): Promise<void> {
    return pruningOver(blobs).deleteCopiesOfTask({
      memberId: "member-1",
      taskId: "task-1",
    });
  }

  async function loseTheAnswer(): Promise<void> {
    blobs.meanwhile.push(() => Promise.reject(new Error("no answer")));
    await expect(handlerOver(blobs).execute(nth(0))).rejects.toThrow(
      "no answer",
    );
    expect(blobs.keys()).toHaveLength(1);
  }

  beforeEach(() => {
    blobs = new SlowBlobStore();
  });

  it("holds no connection while it puts the blob", async () => {
    const pool = new Pool({
      connectionString: container.getConnectionUri(),
      max: 1,
      connectionTimeoutMillis: 2_000,
    });
    const single = new Kysely<ConversationsTables>({
      dialect: new PostgresDialect({ pool }),
    });
    blobs.meanwhile.push(() => sql`select 1`.execute(single));
    try {
      await expect(
        handlerOver(blobs, {
          repository: new ConversationCopyRepository(single),
        }).execute(nth(0)),
      ).resolves.toEqual({ stored: true });
    } finally {
      await single.destroy();
    }
  });

  it("keeps one row and one blob of a chunk sent several times at once", async () => {
    const together = Promise.withResolvers<void>();
    let arrived = 0;
    for (let n = 0; n < 5; n += 1) {
      blobs.meanwhile.push(() => {
        arrived += 1;
        if (arrived === 5) {
          together.resolve();
        }
        return together.promise;
      });
    }
    const handler = handlerOver(blobs);

    await expect(
      Promise.all(Array.from({ length: 5 }, () => handler.execute(nth(0)))),
    ).resolves.toEqual(Array.from({ length: 5 }, () => ({ stored: true })));

    expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the blob again when the sweep of an emptied copy erased it", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await pruningOver(blobs).prune(DELETE_ALL);
    blobs.meanwhile.push(() => pruningOver(blobs).prune(DELETE_ALL));

    await expect(handler.execute(nth(1))).resolves.toEqual({ stored: true });

    expect(blobs.keys()).toEqual([expect.stringContaining(`${COPY}/1_`)]);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the blob again when a sweep that failed half-way erased it", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await pruningOver(blobs).prune(DELETE_ALL);
    const erase = blobs.deletePrefix.bind(blobs);
    vi.spyOn(blobs, "deletePrefix").mockImplementationOnce(async (prefix) => {
      await erase(prefix);
      throw new Error("the bucket stopped answering");
    });
    blobs.meanwhile.push(() =>
      expect(pruningOver(blobs).prune(DELETE_ALL)).rejects.toThrow(
        "could not be erased",
      ),
    );

    await expect(handler.execute(nth(1))).resolves.toEqual({ stored: true });

    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the blob again when a server of the version before erased it, without a trace in the row", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await pruningOver(blobs).prune(DELETE_ALL);
    blobs.meanwhile.push(() => sweepAsTheVersionBefore(blobs));

    await expect(handler.execute(nth(1))).resolves.toEqual({ stored: true });

    expect(blobs.keys()).toEqual([expect.stringContaining(`${COPY}/1_`)]);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the first blob of a copy again when a server of the version before erased it", async () => {
    blobs.meanwhile.push(() => sweepAsTheVersionBefore(blobs));

    await expect(handlerOver(blobs).execute(nth(0))).resolves.toEqual({
      stored: true,
    });

    expect(blobs.keys()).toEqual([expect.stringContaining(`${COPY}/0_`)]);
    await expectBlobsToMatchRows(blobs);
  });

  it("stores a first chunk sent twice at once when one of the two puts fails", async () => {
    const handler = handlerOver(blobs);
    blobs.meanwhile.push(
      () => expect(handler.execute(nth(0))).rejects.toThrow("no answer"),
      () => Promise.reject(new Error("no answer")),
    );

    await expect(handler.execute(nth(0))).resolves.toEqual({ stored: true });

    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  describe("when the first blob landed but its put answered an error", () => {
    it("erases it with the copies of the task", async () => {
      await loseTheAnswer();

      await deleteTask();

      expect(blobs.keys()).toEqual([]);
      expect(await copies()).toEqual([]);
    });

    it("erases it at the next prune, and takes the chunk sent again", async () => {
      await loseTheAnswer();

      await pruningOver(blobs).prune(DELETE_ALL);
      expect(blobs.keys()).toEqual([]);

      await handlerOver(blobs).execute(nth(0));
      expect(blobs.keys()).toHaveLength(1);
      await expectBlobsToMatchRows(blobs);
    });
  });

  it("asks the store for a blob under the lock only when the copy holds no chunk", async () => {
    const handler = handlerOver(blobs);
    const asked = vi.spyOn(blobs, "has");
    await handler.execute(nth(0));
    expect(asked).toHaveBeenCalledTimes(1);
    await handler.execute(nth(1));
    expect(asked).toHaveBeenCalledTimes(1);

    await pruningOver(blobs).prune(DELETE_ALL);
    const put = vi.spyOn(blobs, "put");
    await handler.execute(nth(2));
    await handler.execute(nth(3));

    expect(asked).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("puts the blob again when the copy grew too old and was emptied meanwhile", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await db
      .updateTable("conversation_copy")
      .set({ updated_at: new Date(0) })
      .execute();
    blobs.meanwhile.push(() =>
      pruningOver(blobs).prune({ ...DELETE_ALL, keep: true, maxAgeDays: 1 }),
    );

    await expect(handler.execute(nth(1))).resolves.toEqual({ stored: true });

    await expect(prunedChunks(COPY)).resolves.toBe(1);
    expect(blobs.keys()).toEqual([expect.stringContaining(`${COPY}/1_`)]);
    await expectBlobsToMatchRows(blobs);
  });

  it("stores the chunk whose put failed because its folder was being erased", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await pruningOver(blobs).prune(DELETE_ALL);
    blobs.meanwhile.push(async () => {
      await pruningOver(blobs).prune(DELETE_ALL);
      throw new Error("no such file or directory");
    });

    await expect(handler.execute(nth(1))).resolves.toEqual({ stored: true });

    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the blob again in a copy deleted then begun again, whose own put is not over", async () => {
    const handler = handlerOver(blobs);
    const begun = Promise.withResolvers<void>();
    const first = Promise.withResolvers<void>();
    let again: Promise<unknown> = Promise.resolve();
    blobs.meanwhile.push(async () => {
      await deleteTask();
      again = handler.execute(nth(0));
      await begun.promise;
    });
    blobs.meanwhile.push(() => {
      for (const key of blobs.keys()) {
        void blobs.delete(key);
      }
      begun.resolve();
      return first.promise;
    });

    await expect(handler.execute(nth(0))).resolves.toEqual({ stored: true });
    await expectBlobsToMatchRows(blobs);
    first.resolve();

    await expect(again).resolves.toEqual({ stored: true });
    expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
    await expectBlobsToMatchRows(blobs);
  });

  it("erases the blob of a chunk refused because another took its number", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    const other = command(LINES, { seq: 1, start: 100 });
    blobs.meanwhile.push(() => handler.execute(other));

    await expect(handler.execute(nth(1))).rejects.toThrow(
      ConversationConflictException,
    );

    expect(await chunkKeys()).toContainEqual(
      expect.stringContaining(sha256(LINES)),
    );
    await expectBlobsToMatchRows(blobs);
  });

  it("keeps the blob a row holds when the same bytes are refused under other names", async () => {
    const handler = handlerOver(blobs);
    blobs.meanwhile.push(async () => {
      await deleteTask();
      await handler.execute(nth(0, { memberId: "member-2" }));
    });

    await expect(handler.execute(nth(0))).rejects.toThrow(
      ConversationConflictException,
    );

    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  it("puts the blob again when a refused chunk of the same bytes erased it", async () => {
    const handler = handlerOver(blobs);
    const refused = Promise.withResolvers<void>();
    const landed = Promise.withResolvers<void>();
    const taker = Promise.withResolvers<unknown>();
    blobs.meanwhile.push(async () => {
      await deleteTask();
      taker.resolve(handler.execute(nth(0, { memberId: "member-2" })));
      await landed.promise;
    });
    blobs.meanwhile.push(() => {
      landed.resolve();
      return refused.promise;
    });

    await expect(handler.execute(nth(0))).rejects.toThrow(
      ConversationConflictException,
    );
    expect(blobs.keys()).toEqual([]);
    refused.resolve();

    await expect(taker.promise).resolves.toEqual({ stored: true });
    expect(blobs.keys()).toHaveLength(1);
    await expectBlobsToMatchRows(blobs);
  });

  it("refuses the chunk all the same when its blob cannot be erased", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    vi.spyOn(blobs, "delete").mockRejectedValue(new Error("the disk is gone"));
    const other = command(LINES, { seq: 1, start: 100 });
    blobs.meanwhile.push(() => handler.execute(other));

    await expect(handler.execute(nth(1))).rejects.toThrow(
      ConversationConflictException,
    );

    expect(warnings).toEqual([
      "the blob of a refused chunk could not be erased",
    ]);
  });

  it("erases at the next prune the blob of a refused chunk it could not erase, in a folder erased meanwhile", async () => {
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await pruningOver(blobs).prune(DELETE_ALL);
    const other = command(LINES, { seq: 1, start: 100 });
    blobs.meanwhile.push(async () => {
      await handler.execute(other);
      await pruningOver(blobs).prune(DELETE_ALL);
      await blobs.put(blobOf(nth(1)));
      vi.spyOn(blobs, "delete").mockRejectedValueOnce(
        new Error("the disk is gone"),
      );
    });
    await handler.execute(nth(1));
    expect(blobs.keys()).toHaveLength(1);

    await pruningOver(blobs).prune(DELETE_ALL);

    expect(blobs.keys()).toEqual([]);
  });

  it("does not bring back the blob of a chunk stored then pruned while it was sent again", async () => {
    const handler = handlerOver(blobs);
    blobs.meanwhile.push(async () => {
      await handler.execute(nth(0));
      await pruningOver(blobs).prune(DELETE_ALL);
      await blobs.put(blobOf(nth(0)));
    });

    await expect(handler.execute(nth(0))).resolves.toEqual({ stored: true });

    await expect(prunedChunks(COPY)).resolves.toBe(1);
    expect(blobs.keys()).toEqual([]);
  });

  describe("when the server stopped between the put and the row", () => {
    class StoppingRepository extends ConversationCopyRepository {
      #calls = 0;

      public override withCopy<T>(
        copyId: string,
        work: (copy: LockedCopy) => Promise<T>,
      ): Promise<T> {
        this.#calls += 1;
        return this.#calls === 1
          ? super.withCopy(copyId, work)
          : Promise.reject(new Error("the server stopped"));
      }
    }

    it("erases, at the next prune, what it left in a folder already erased once", async () => {
      await handlerOver(blobs).execute(nth(0));
      await pruningOver(blobs).prune(DELETE_ALL);
      expect(blobs.keys()).toEqual([]);
      const stopping = new StoppingRepository(db);
      await expect(
        handlerOver(blobs, { repository: stopping }).execute(nth(1)),
      ).rejects.toThrow("the server stopped");
      expect(blobs.keys()).toHaveLength(1);

      await pruningOver(blobs).prune(DELETE_ALL);

      expect(blobs.keys()).toEqual([]);
    });

    async function stopAfterThePut(): Promise<void> {
      const stopping = new StoppingRepository(db);
      await expect(
        handlerOver(blobs, { repository: stopping }).execute(nth(0)),
      ).rejects.toThrow("the server stopped");
      expect(blobs.keys()).toHaveLength(1);
      expect(await chunkKeys()).toEqual([]);
    }

    it("stores the chunk sent again, once", async () => {
      await stopAfterThePut();

      await expect(handlerOver(blobs).execute(nth(0))).resolves.toEqual({
        stored: true,
      });

      expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
      await expectBlobsToMatchRows(blobs);
    });

    it("erases the blob with the copies of the task", async () => {
      await stopAfterThePut();

      await deleteTask();

      expect(blobs.keys()).toEqual([]);
      expect(await copies()).toEqual([]);
    });
  });
});

class JitteryBlobStore extends InMemoryBlobStoreAdapter {
  public constructor(private readonly random: () => number) {
    super();
  }

  public override async put(blob: BlobInput): Promise<void> {
    await this.pause();
    await super.put(blob);
    await this.pause();
  }

  public override async delete(key: string): Promise<void> {
    await this.pause();
    await super.delete(key);
  }

  public override async deletePrefix(prefix: string): Promise<void> {
    await this.pause();
    await super.deletePrefix(prefix);
    await this.pause();
  }

  private pause(): Promise<void> {
    return setTimeout(this.random() * 8);
  }
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

async function versionedChunkKeys(): Promise<Map<string, string>> {
  const rows = await db
    .selectFrom("conversation_chunk as chunk")
    .innerJoin("conversation_copy as copy", "copy.id", "chunk.copy_id")
    .select(["copy.id", "seq", "hash", sql<string>`copy.xmin::text`.as("at")])
    .execute();
  return new Map(
    rows.map(({ id, seq, hash, at }) => [
      chunkKeyOf({ organizationId: ORGANIZATION, copyId: id, seq, hash }),
      at,
    ]),
  );
}

async function rowsWithoutBlob(
  blobs: InMemoryBlobStoreAdapter,
): Promise<string[]> {
  const before = await versionedChunkKeys();
  const kept = new Set(blobs.keys());
  const after = await versionedChunkKeys();
  return [...before]
    .filter(([key, at]) => !kept.has(key) && after.get(key) === at)
    .map(([key]) => key);
}

describe("AppendConversationChunkCommandHandler, against every way a blob is erased", () => {
  it.each([1, 2, 3, 4, 5, 6])(
    "leaves a blob for each row and a row for each blob, seed %i",
    async (seed) => {
      const random = seeded(seed);
      const blobs = new JitteryBlobStore(random);
      const handler = handlerOver(blobs);
      const erasing = new AbortController();

      async function send(copyId: string, seq: number): Promise<number> {
        const retries = await Promise.allSettled(
          Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
            handler.execute(nth(seq, { copyId })),
          ),
        );
        const refused = retries.filter(({ status }) => status === "rejected");
        for (const refusal of refused) {
          expect(refusal).toMatchObject({
            reason: expect.any(ConversationConflictException),
          });
        }
        return refused.length > 0 ? 0 : seq + 1;
      }

      async function device(copyId: string): Promise<void> {
        let seq = 0;
        while (!erasing.signal.aborted) {
          seq = await send(copyId, seq);
        }
        for (let last = 0; last < 5; last += 1) {
          seq = await send(copyId, seq);
        }
      }

      async function erase(): Promise<void> {
        for (let round = 0; round < 15; round += 1) {
          await setTimeout(random() * 25);
          await (random() < 0.3
            ? pruningOver(blobs).deleteCopiesOfTask({
                memberId: "member-1",
                taskId: "task-1",
              })
            : pruningOver(blobs).prune(DELETE_ALL));
        }
      }

      const missing = new Set<string>();
      const over = new AbortController();
      async function watch(): Promise<void> {
        while (!over.signal.aborted) {
          for (const key of await rowsWithoutBlob(blobs)) {
            missing.add(key);
          }
        }
      }

      const watching = watch();
      await Promise.all([
        device(COPY),
        device(OTHER_COPY),
        device(COPY),
        Promise.all([erase(), erase()]).finally(() => {
          erasing.abort();
        }),
      ]).finally(() => {
        over.abort();
      });
      await watching;

      expect([...missing]).toEqual([]);
      expect(blobs.keys().length).toBeGreaterThan(0);
      await expectBlobsToMatchRows(blobs);
      expect(warnings).toEqual([]);
    },
  );
});

const FILE = "0195f0c4-5b7a-7000-8000-0000000000f1";
const NEWER_FILE = "0195f0c4-5b7a-7000-8000-0000000000f2";
const SUBAGENT = "subagents/agent-a1.jsonl";

function sideChunk(
  text: string,
  overrides: Partial<AppendConversationChunkProps> & { path?: string } = {},
): AppendConversationChunkCommand {
  const raw = new TextEncoder().encode(text);
  const { path = SUBAGENT, ...props } = overrides;
  return command(raw, {
    copyId: FILE,
    of: { sideOf: COPY, path, wholeHash: sha256(raw) },
    ...props,
  });
}

function sideFiles(owner = "member-1") {
  return new ConversationCopyRepository(db).listOwnSideFiles({
    organizationId: ORGANIZATION,
    owner,
    copyId: COPY,
    before: null,
    limit: 10,
  });
}

describe("the side files of a conversation copy", () => {
  it("are listed with their copy once whole, and never among the copies", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await handler.execute(nth(0));
    const first = new TextEncoder().encode("one ");
    const second = new TextEncoder().encode("two");
    await handler.execute(
      command(first, {
        copyId: FILE,
        of: { sideOf: COPY, path: SUBAGENT, wholeHash: null },
      }),
    );
    expect(await sideFiles()).toEqual([]);

    const whole = sha256(new TextEncoder().encode("one two"));
    const last = command(second, {
      copyId: FILE,
      seq: 1,
      start: first.length,
      of: { sideOf: COPY, path: SUBAGENT, wholeHash: whole },
    });
    await handler.execute(last);
    await handler.execute(last);

    expect(await sideFiles()).toEqual([
      {
        id: FILE,
        path: SUBAGENT,
        chunks: 2,
        rawBytes: 7,
        hash: whole,
        isComplete: true,
      },
    ]);
    expect(await sideFiles("member-2")).toEqual([]);
    expect((await listed()).map(({ id }) => id)).toEqual([COPY]);
  });

  it("keep an empty file", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await handler.execute(nth(0));
    await handler.execute(sideChunk(""));

    expect(await sideFiles()).toMatchObject([{ rawBytes: 0, chunks: 1 }]);
  });

  it("give way to a newer version of the same file once it is whole, blobs included", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await handler.execute(sideChunk("before"));
    await handler.execute(sideChunk("after!", { copyId: NEWER_FILE }));

    expect(await sideFiles()).toMatchObject([{ id: NEWER_FILE }]);
    expect(
      await blobs.has(
        chunkKeyOf({
          organizationId: ORGANIZATION,
          copyId: FILE,
          seq: 0,
          hash: sha256(new TextEncoder().encode("before")),
        }),
      ),
    ).toBe(false);
    expect((await copies()).length).toBe(2);
  });

  it("keep the newer version when a request for an older one arrives again", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    const third = "0195f0c4-5b7a-7000-8000-0000000000f0";
    await handler.execute(nth(0));
    await handler.execute(sideChunk("before"));
    await handler.execute(sideChunk("after!", { copyId: NEWER_FILE }));
    await handler.execute(sideChunk("latest", { copyId: third }));

    for (const late of [
      sideChunk("before"),
      sideChunk("after!", { copyId: NEWER_FILE }),
    ]) {
      await expect(handler.execute(late)).rejects.toThrow(
        ConversationConflictException,
      );
    }

    expect(await sideFiles()).toMatchObject([{ id: third }]);
    expect((await copies()).length).toBe(2);
    await expectBlobsToMatchRows(blobs);
  });

  it("count every version of one file whose upload never ended", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await handler.execute(nth(0));
    await handler.execute(
      sideChunk("half", {
        of: { sideOf: COPY, path: SUBAGENT, wholeHash: null },
      }),
    );
    await db
      .updateTable("conversation_copy")
      .set({ raw_bytes: CONVERSATION_SIDE_FILES_LARGEST_BYTES })
      .where("id", "=", FILE)
      .execute();

    await expect(
      handler.execute(sideChunk("again", { copyId: NEWER_FILE })),
    ).rejects.toThrow(ConversationTooLargeException);
  });

  it("leave room for the newer version of a file that fills it alone", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await handler.execute(nth(0));
    await handler.execute(sideChunk("before"));
    await db
      .updateTable("conversation_copy")
      .set({ raw_bytes: CONVERSATION_SIDE_FILES_LARGEST_BYTES })
      .where("id", "=", FILE)
      .execute();

    await expect(
      handler.execute(sideChunk("after!", { copyId: NEWER_FILE })),
    ).resolves.toEqual({ stored: true });
  });

  it("go when their upload did not end in seven days, and can be sent again under another id", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    const now = new FakeClockAdapter().now().getTime();
    const unfinished = {
      of: { sideOf: COPY, path: SUBAGENT, wholeHash: null },
    } as const;
    await handler.execute(nth(0));
    await handler.execute(sideChunk("whole", { path: "whole" }));
    await handler.execute(
      sideChunk("half", { ...unfinished, copyId: NEWER_FILE }),
    );
    const idleSince = (days: number) =>
      db
        .updateTable("conversation_copy")
        .set({ updated_at: new Date(now - days * 86_400_000) })
        .execute();

    await idleSince(6);
    await pruningOver(blobs).prune({ ...DELETE_ALL, keep: true });
    expect(await copies()).toHaveLength(3);

    await idleSince(8);
    const marked = {
      organizationId: ORGANIZATION,
      owner: "member-1",
      copyIds: [COPY],
    };
    const repository = new ConversationCopyRepository(db);
    await repository.markMoved({ ...marked, movedAt: AT });
    await pruningOver(blobs).prune({ ...DELETE_ALL, keep: true });
    expect(await copies()).toHaveLength(3);
    await repository.markMoved({ ...marked, movedAt: null });

    const revoked = {
      organizationId: ORGANIZATION,
      kind: "conversations",
      policyRevision: 99,
      limitRevision: null,
    } as const;
    await pruningOver(blobs).prune({
      ...DELETE_ALL,
      keep: true,
      grant: revoked,
    });
    expect(await copies()).toHaveLength(3);

    await pruningOver(blobs).prune({ ...DELETE_ALL, keep: true });
    expect((await copies()).length).toBe(2);
    await expectBlobsToMatchRows(blobs);

    await expect(
      handler.execute(
        sideChunk("next", {
          ...unfinished,
          copyId: NEWER_FILE,
          seq: 1,
          start: 4,
        }),
      ),
    ).rejects.toThrow(ConversationConflictException);
    await handler.execute(sideChunk("half", { copyId: randomUUIDv7() }));
    expect(await sideFiles()).toHaveLength(2);
  });

  it("are refused without their copy, beside another member's, and beside a side file", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await expect(handler.execute(sideChunk("alone"))).rejects.toThrow(
      ConversationConflictException,
    );
    await handler.execute(nth(0));
    await expect(
      handler.execute(sideChunk("theirs", { memberId: "member-2" })),
    ).rejects.toThrow(ConversationConflictException);
    await handler.execute(sideChunk("mine"));
    await expect(
      handler.execute(
        sideChunk("nested", {
          copyId: NEWER_FILE,
          of: { sideOf: FILE, path: "a", wholeHash: null },
        }),
      ),
    ).rejects.toThrow(ConversationConflictException);
  });

  it("are refused once the files beside a copy take more than they may together", async () => {
    const handler = handlerOver(new InMemoryBlobStoreAdapter());
    await handler.execute(nth(0));
    await handler.execute(sideChunk("large", { path: "subagents/large" }));
    await db
      .updateTable("conversation_copy")
      .set({ raw_bytes: CONVERSATION_SIDE_FILES_LARGEST_BYTES })
      .where("id", "=", FILE)
      .execute();

    await expect(
      handler.execute(sideChunk("more", { copyId: NEWER_FILE })),
    ).rejects.toThrow(ConversationTooLargeException);
  });

  it("count, leave and are held with their conversation, as one", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await handler.execute(sideChunk("beside"));
    const repository = new ConversationCopyRepository(db);
    await expect(
      repository.markMoved({
        organizationId: ORGANIZATION,
        owner: "member-1",
        copyIds: [COPY, FILE],
        movedAt: new Date("2026-12-10T10:00:00.000Z"),
      }),
    ).resolves.toEqual([COPY]);
    const { bytes } = await repository.stored(ORGANIZATION);

    await expect(repository.stored(ORGANIZATION)).resolves.toEqual({
      bytes,
      count: 1,
      heldBytes: bytes,
    });
    await expect(repository.shares(ORGANIZATION)).resolves.toMatchObject([
      { bytes, count: 1 },
    ]);
    await expect(pruningOver(blobs).preview(DELETE_ALL)).resolves.toEqual({
      bytes,
      count: 1,
      heldBytes: bytes,
    });

    await pruningOver(blobs).prune(DELETE_ALL);

    await expect(repository.stored(ORGANIZATION)).resolves.toMatchObject({
      bytes: 0,
    });
    expect(blobs.keys()).toEqual([]);
  });

  it("stay with a conversation marked as moved, the only copy of it, until it is no longer", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await handler.execute(sideChunk("beside"));
    const repository = new ConversationCopyRepository(db);
    const marked = {
      organizationId: ORGANIZATION,
      owner: "member-1",
      copyIds: [COPY],
    };
    const task = { memberId: "member-1", taskId: "task-1" };
    await repository.markMoved({ ...marked, movedAt: AT });

    await pruningOver(blobs).deleteCopiesOfTask(task);
    expect(await copies()).toHaveLength(2);
    expect(blobs.keys()).toHaveLength(2);

    await repository.markMoved({ ...marked, movedAt: null });
    await pruningOver(blobs).deleteCopiesOfTask(task);
    expect(await copies()).toEqual([]);
  });

  it("leave with the conversations of their task", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs);
    await handler.execute(nth(0));
    await handler.execute(sideChunk("beside"));

    await pruningOver(blobs).deleteCopiesOfTask({
      memberId: "member-1",
      taskId: "task-1",
    });

    expect(await copies()).toEqual([]);
    await expect(handler.execute(sideChunk("late"))).rejects.toThrow(
      ConversationConflictException,
    );
  });
});

function expectConflict(error: unknown): void {
  expect(error).toBeInstanceOf(ConversationConflictException);
}

async function repeat(times: number, work: () => Promise<void>): Promise<void> {
  for (let time = 0; time < times; time += 1) {
    await work();
  }
}

describe("the counters of the copies", () => {
  it("match the chunks and the blobs after uploads at the limit, prunes and a Return at once", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const handler = handlerOver(blobs, { maxBytes: 20_000, confirmed: true });
    const mains = Array.from({ length: 8 }, () => randomUUIDv7());

    async function upload(copyId: string, taskId: string): Promise<void> {
      for (let seq = 0; seq < 8; seq += 1) {
        await handler
          .execute(
            command(randomBytes(700), {
              copyId,
              seq,
              start: seq * 700,
              of: { ...NAMES, taskId },
            }),
          )
          .catch(expectConflict);
        await Promise.all(
          ["a", "b"].map((path) => {
            const raw = randomBytes(300);
            return handler
              .execute(
                command(raw, {
                  copyId: randomUUIDv7(),
                  of: { sideOf: copyId, path, wholeHash: sha256(raw) },
                }),
              )
              .catch(expectConflict);
          }),
        );
      }
    }
    const pruneToLimit = () =>
      pruningOver(blobs).prune({ ...DELETE_ALL, keep: true, maxBytes: 12_000 });

    await Promise.all([
      ...mains.map((copyId, index) =>
        upload(copyId, `task-${String(index % 3)}`),
      ),
      repeat(15, pruneToLimit),
      repeat(15, pruneToLimit),
      repeat(5, () =>
        pruningOver(blobs).deleteCopiesOfTask({
          memberId: "member-1",
          taskId: "task-1",
        }),
      ),
    ]);
    await pruningOver(blobs).prune({ ...DELETE_ALL, keep: true });

    const { rows } = await sql`
      select copy.id from conversation_copy copy
      left join conversation_chunk chunk on chunk.copy_id = copy.id
      group by copy.id
      having copy.stored_bytes <> coalesce(sum(chunk.stored_size), 0)`.execute(
      db,
    );
    expect(rows).toEqual([]);
    expect(blobs.keys().length).toBeGreaterThan(0);
    await expectBlobsToMatchRows(blobs);
    expect(warnings).toEqual([]);
  });
});
