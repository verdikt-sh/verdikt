import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ConversationCopyRepository } from "./conversation-copy.repository";
import type { NewChunk, NewCopy } from "./conversation-copy.repository.port";
import { ConversationPruningRepository } from "./conversation-pruning.repository";
import type { ConversationsTables } from "./conversations.tables";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const COPY = "0195f0c4-5b7a-7000-8000-0000000000c1";
const AT = new Date("2026-11-26T10:00:00.000Z");

let container: StartedPostgreSqlContainer;
let db: Kysely<ConversationsTables>;
let repository: ConversationCopyRepository;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<ConversationsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  repository = new ConversationCopyRepository(db);
});

afterEach(async () => {
  await sql`delete from conversation_copy`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

const NAMES: NewCopy = {
  organizationId: ORGANIZATION,
  owner: "member-1",
  taskId: "task-1",
  sessionId: "session-1",
  conversationId: "conversation-1",
  side: null,
  at: AT,
};

function nth(seq: number, overrides: Partial<NewChunk> = {}): NewChunk {
  return {
    ...NAMES,
    seq,
    start: seq * 1000,
    rawSize: 1000,
    storedSize: 300,
    hash: String(seq).repeat(64),
    ...overrides,
  };
}

function copies(): Promise<unknown[]> {
  return db
    .selectFrom("conversation_copy")
    .select(["id", "owner", "chunks", "raw_bytes", "stored_bytes"])
    .orderBy("id")
    .execute();
}

function chunks(): Promise<unknown[]> {
  return db
    .selectFrom("conversation_chunk")
    .select(["copy_id", "seq", "start", "raw_size", "stored_size", "hash"])
    .orderBy("copy_id")
    .orderBy("seq")
    .execute();
}

describe("ConversationCopyRepository.withCopy", () => {
  it("reads no head for a copy it does not hold, then opens it once", async () => {
    await repository.withCopy(COPY, async (copy) => {
      expect(await copy.head()).toBeNull();
      expect(await copy.open(NAMES)).toBe(true);
      expect(await copy.open(NAMES)).toBe(false);
      expect(await copy.head()).toEqual({
        organizationId: ORGANIZATION,
        owner: "member-1",
        taskId: "task-1",
        sessionId: "session-1",
        conversationId: "conversation-1",
        chunks: 0,
        prunedChunks: 0,
        rawBytes: 0,
        isBeingDeleted: false,
        isFolderErased: false,
        side: null,
        version: expect.stringMatching(/^\d+$/u),
      });
    });
  });

  it("adds each chunk and counts it on its copy", async () => {
    await repository.withCopy(COPY, async (copy) => {
      await copy.open(NAMES);
      for (const seq of [0, 1, 2]) {
        await copy.addChunk(nth(seq));
      }
      expect(await copy.held(1)).toEqual({
        start: 1000,
        hash: "1".repeat(64),
      });
      expect(await copy.held(3)).toBeNull();
    });

    expect(await copies()).toEqual([
      {
        id: COPY,
        owner: "member-1",
        chunks: 3,
        raw_bytes: 3000,
        stored_bytes: 900,
      },
    ]);
    expect(await chunks()).toEqual(
      [0, 1, 2].map((seq) => ({
        copy_id: COPY,
        seq,
        start: seq * 1000,
        raw_size: 1000,
        stored_size: 300,
        hash: String(seq).repeat(64),
      })),
    );
  });

  it("passes over a chunk the organization does not keep: the copy advances and holds nothing of it", async () => {
    await repository.withCopy(COPY, async (copy) => {
      await copy.open(NAMES);
      await copy.skipChunk(nth(0));
    });

    await repository.withCopy(COPY, async (copy) => {
      await expect(copy.head()).resolves.toMatchObject({
        chunks: 1,
        prunedChunks: 1,
        rawBytes: 1000,
      });
    });
    expect(await chunks()).toEqual([]);
  });

  it("keeps nothing of a copy when its work fails", async () => {
    await expect(
      repository.withCopy(COPY, async (copy) => {
        await copy.open(NAMES);
        await copy.addChunk(nth(0));
        throw new Error("the disk is gone");
      }),
    ).rejects.toThrow("the disk is gone");

    expect(await copies()).toEqual([]);
    expect(await chunks()).toEqual([]);
  });

  it("deletes the chunks of a copy with it", async () => {
    await repository.withCopy(COPY, async (copy) => {
      await copy.open(NAMES);
      await copy.addChunk(nth(0));
      await copy.addChunk(nth(1));
    });

    await db.deleteFrom("conversation_copy").where("id", "=", COPY).execute();

    expect(await chunks()).toEqual([]);
  });
});

describe("ConversationCopyRepository, over a copy opened for a chunk still on its way", () => {
  it("counts it nowhere and lists it to no one until it holds its first chunk", async () => {
    const own = {
      organizationId: ORGANIZATION,
      owner: NAMES.owner,
      sessionIds: [NAMES.sessionId],
      before: null,
      limit: 10,
    };
    const since = {
      organizationId: ORGANIZATION,
      since: new Date(0),
      until: null,
      memberId: null,
    };
    await repository.withCopy(COPY, (copy) => copy.open(NAMES));

    await expect(repository.listOwn(own)).resolves.toEqual([]);
    await expect(repository.figures(since)).resolves.toEqual([]);
    await expect(repository.stored(ORGANIZATION)).resolves.toEqual({
      bytes: 0,
      count: 0,
      heldBytes: 0,
    });

    await repository.withCopy(COPY, (copy) => copy.addChunk(nth(0)));

    await expect(repository.listOwn(own)).resolves.toHaveLength(1);
    await expect(repository.figures(since)).resolves.toHaveLength(1);
    await expect(repository.stored(ORGANIZATION)).resolves.toEqual({
      bytes: 300,
      count: 1,
      heldBytes: 0,
    });
  });
});

function version(): Promise<string | undefined> {
  return repository.withCopy(
    COPY,
    async (copy) => (await copy.head())?.version,
  );
}

describe("the version of a conversation copy", () => {
  it("stays while the copy is only read, and changes with each write, a new copy under the same id included", async () => {
    const erasing = new ConversationPruningRepository(db);
    await repository.withCopy(COPY, (copy) => copy.open(NAMES));
    const seen = [await version()];
    await expect(version()).resolves.toBe(seen[0]);

    for (const write of [
      () => repository.withCopy(COPY, (copy) => copy.renewVersion()),
      () =>
        erasing.eraseEmptied({
          copyId: COPY,
          at: AT,
          erase: () => Promise.resolve(),
        }),
      () => repository.withCopy(COPY, (copy) => copy.addChunk(nth(0))),
      () => erasing.emptyCopiesOfTask(NAMES, AT),
      async () => {
        await erasing.deleteCopy(COPY, () => Promise.resolve());
        await repository.withCopy(COPY, (copy) => copy.open(NAMES));
      },
    ]) {
      await write();
      seen.push(await version());
    }

    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).not.toContain(undefined);
  });
});
