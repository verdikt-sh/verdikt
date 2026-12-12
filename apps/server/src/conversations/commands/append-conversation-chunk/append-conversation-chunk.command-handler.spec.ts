import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { CONVERSATION_COPY_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { BlobInput } from "~/blob-store/adapters/blob-store/blob-store.port";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import type { ConversationsTables } from "~/conversations/database/conversations.tables";
import {
  ConversationConflictException,
  ConversationHashMismatchException,
  ConversationStoreFullException,
  ConversationTooLargeException,
} from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";

import {
  AppendConversationChunkCommand,
  type AppendConversationChunkProps,
} from "./append-conversation-chunk.command";
import { AppendConversationChunkCommandHandler } from "./append-conversation-chunk.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const OTHER_ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000002";
const COPY = "0195f0c4-5b7a-7000-8000-0000000000c1";
const OTHER_COPY = "0195f0c4-5b7a-7000-8000-0000000000c2";
const AT = new Date("2026-11-26T10:00:00.000Z");
const MIB = 1024 * 1024;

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
    conversationId: "conversation-1",
    sessionId: "session-1",
    taskId: "task-1",
    seq: 0,
    start: 0,
    hash: sha256(raw),
    gzipped: new Uint8Array(gzipSync(raw)),
    ...overrides,
  });
}

function handlerOver(
  blobs: InMemoryBlobStoreAdapter,
  config = new CoreConfigService({}),
): AppendConversationChunkCommandHandler {
  return new AppendConversationChunkCommandHandler(
    new BlobStoreService(blobs),
    new ConversationCopyRepository(db),
    new ChunkDomainService(),
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    config,
    new ClockService(new FakeClockAdapter()),
  );
}

class StoreWhile extends InMemoryBlobStoreAdapter {
  readonly #meanwhile: () => Promise<void>;

  public constructor(meanwhile: () => Promise<void>) {
    super();
    this.#meanwhile = meanwhile;
  }

  public override async put(blob: BlobInput): Promise<void> {
    await this.#meanwhile();
    await super.put(blob);
  }
}

async function openTransactions(): Promise<number> {
  const { rows } = await sql<{ open: number }>`
    select count(*)::int as open from pg_stat_activity
    where datname = current_database() and state like 'idle in transaction%'
  `.execute(db);
  return rows[0]?.open ?? 0;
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

  it("refuses a chunk past the cap on what the organization keeps, counting its every copy and no other organization's", async () => {
    const blobs = new InMemoryBlobStoreAdapter();
    const config = new CoreConfigService({
      VERDIKT_CONVERSATIONS_MAX_GB: 0.000001,
    });
    const cap = config.getConversationsMaxBytes();
    const sent = nth(0);
    const size = sent.props.gzipped.length;
    await seedCopy({
      id: OTHER_COPY,
      organizationId: OTHER_ORGANIZATION,
      rawBytes: 1,
      storedBytes: cap,
    });
    await seedCopy({
      id: "0195f0c4-5b7a-7000-8000-0000000000c3",
      organizationId: ORGANIZATION,
      rawBytes: 1,
      storedBytes: cap - size + 1,
    });

    await expect(handlerOver(blobs, config).execute(sent)).rejects.toThrow(
      ConversationStoreFullException,
    );
    expect(blobs.keys()).toEqual([]);
    expect(await copies()).toHaveLength(2);

    await db
      .updateTable("conversation_copy")
      .set({ stored_bytes: cap - size })
      .where("org_id", "=", ORGANIZATION)
      .execute();
    await expect(handlerOver(blobs, config).execute(sent)).resolves.toEqual({
      stored: true,
    });
  });

  it("refuses every chunk under a cap of 0", async () => {
    await expect(
      handlerOver(
        new InMemoryBlobStoreAdapter(),
        new CoreConfigService({ VERDIKT_CONVERSATIONS_MAX_GB: 0 }),
      ).execute(command(LINES)),
    ).rejects.toThrow(ConversationStoreFullException);
  });

  it("keeps no copy when its first chunk could not be stored", async () => {
    await expect(
      handlerOver(new UnwritableBlobStore()).execute(command(LINES)),
    ).rejects.toThrow("the disk is gone");

    expect(await copies()).toEqual([]);
  });

  it("writes the blob with no transaction open", async () => {
    const open: number[] = [];
    const blobs = new StoreWhile(async () => {
      open.push(await openTransactions());
    });
    const handler = handlerOver(blobs);

    await handler.execute(nth(0));
    await handler.execute(nth(1));

    expect(open).toEqual([0, 0]);
    expect(await copies()).toEqual([{ id: COPY, chunks: 2, raw_bytes: 200 }]);
  });

  it("answers a chunk it holds as stored without writing its blob again", async () => {
    await handlerOver(new InMemoryBlobStoreAdapter()).execute(nth(0));

    await expect(
      handlerOver(new UnwritableBlobStore()).execute(nth(0)),
    ).resolves.toEqual({ stored: true });
  });

  it("keeps a chunk once when the same one lands while its blob is written", async () => {
    const other = handlerOver(new InMemoryBlobStoreAdapter());
    const blobs = new StoreWhile(async () => {
      await other.execute(nth(0));
    });

    await expect(handlerOver(blobs).execute(nth(0))).resolves.toEqual({
      stored: true,
    });

    expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
  });

  it("refuses a chunk when other bytes take its number while its blob is written", async () => {
    const other = handlerOver(new InMemoryBlobStoreAdapter());
    const blobs = new StoreWhile(async () => {
      await other.execute(nth(0));
    });

    await expect(handlerOver(blobs).execute(command(LINES))).rejects.toThrow(
      ConversationConflictException,
    );

    expect(await copies()).toEqual([{ id: COPY, chunks: 1, raw_bytes: 100 }]);
  });

  it("refuses a chunk when the organization reaches its cap while its blob is written", async () => {
    const config = new CoreConfigService({
      VERDIKT_CONVERSATIONS_MAX_GB: 0.000001,
    });
    const blobs = new StoreWhile(() =>
      seedCopy({
        id: OTHER_COPY,
        organizationId: ORGANIZATION,
        rawBytes: 1,
        storedBytes: config.getConversationsMaxBytes(),
      }),
    );

    await expect(handlerOver(blobs, config).execute(nth(0))).rejects.toThrow(
      ConversationStoreFullException,
    );

    expect(await copies()).toEqual([
      { id: OTHER_COPY, chunks: 1, raw_bytes: 1 },
    ]);
  });
});
