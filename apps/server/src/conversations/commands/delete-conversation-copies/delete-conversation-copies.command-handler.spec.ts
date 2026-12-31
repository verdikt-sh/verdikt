import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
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
import type { BlobInput } from "~/blob-store/adapters/blob-store/blob-store.port";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { AppendConversationChunkCommand } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command";
import { AppendConversationChunkCommandHandler } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command-handler";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { ConversationPruningRepository } from "~/conversations/database/conversation-pruning.repository";
import type { ConversationsTables } from "~/conversations/database/conversations.tables";
import { copyFolderOf } from "~/conversations/domain/conversation-copy/chunk-key";
import { ConversationConflictException } from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";

import { DeleteConversationCopiesCommand } from "./delete-conversation-copies.command";
import { DeleteConversationCopiesCommandHandler } from "./delete-conversation-copies.command-handler";

const OURS = "org-1";
const OTHERS = "org-2";
const TASK = "task-1";
const MEMBER = "member-1";
const COPY = "copy-1";
const AT = new Date("2026-12-20T10:00:00.000Z");
const CHUNK = "a line of the conversation\n";
const NOTHING = { copies: [], chunks: [], blobs: [] };

class Gate {
  readonly #opened = Promise.withResolvers<void>();

  readonly #reached = Promise.withResolvers<void>();

  public readonly reached = this.#reached.promise;

  public open(): void {
    this.#opened.resolve();
  }

  public pass(): Promise<void> {
    this.#reached.resolve();
    return this.#opened.promise;
  }
}

class GatedStore extends InMemoryBlobStoreAdapter {
  public putGate: Gate | null = null;

  public deleteGate: Gate | null = null;

  public refusals = 0;

  public override async put(blob: BlobInput): Promise<void> {
    await this.putGate?.pass();
    await super.put(blob);
  }

  public override async deletePrefix(prefix: string): Promise<void> {
    await this.deleteGate?.pass();
    if (this.refusals > 0) {
      this.refusals -= 1;
      throw new Error("the disk is gone");
    }
    await super.deletePrefix(prefix);
  }
}

interface Sent {
  copyId?: string;
  memberId?: string;
  taskId?: string;
  organizationId?: string;
  seq?: number;
}

let container: StartedPostgreSqlContainer;
let db: Kysely<ConversationsTables>;
let store: GatedStore;

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<ConversationsTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
});

beforeEach(async () => {
  store = new GatedStore();
  await sql`delete from conversation_copy`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function pruningOf(organizationId: string): ConversationPruningService {
  return new ConversationPruningService(
    new ConversationPruningRepository(db),
    new BlobStoreService(store),
    { organizationId: () => organizationId } as AccountsService,
    new ClockService(new FakeClockAdapter(AT)),
  );
}

async function send({
  copyId = COPY,
  memberId = MEMBER,
  taskId = TASK,
  organizationId = OURS,
  seq = 0,
}: Sent = {}): Promise<void> {
  await new AppendConversationChunkCommandHandler(
    new BlobStoreService(store),
    new ConversationCopyRepository(db),
    new ChunkDomainService(),
    { organizationId: () => organizationId } as AccountsService,
    new ClockService(new FakeClockAdapter(AT)),
    {
      policyOf: () =>
        Promise.resolve({
          keep: true,
          maxBytes: null,
          confirmed: true,
          grant: null,
        }),
    },
    pruningOf(organizationId),
    {
      makeRoom: () => Promise.resolve(),
      takes: () => Promise.resolve(true),
    },
    { warn: vi.fn() },
  ).execute(
    new AppendConversationChunkCommand({
      memberId,
      copyId,
      of: {
        taskId,
        conversationId: "conversation-1",
        sessionId: "session-1",
      },
      seq,
      start: seq * CHUNK.length,
      hash: createHash("sha256").update(CHUNK).digest("hex"),
      gzipped: gzipSync(CHUNK),
    }),
  );
}

function deleteCopies(): Promise<void> {
  return new DeleteConversationCopiesCommandHandler(pruningOf(OURS)).execute(
    new DeleteConversationCopiesCommand({ memberId: MEMBER, taskId: TASK }),
  );
}

async function kept() {
  const copies = await db
    .selectFrom("conversation_copy")
    .select("id")
    .orderBy("id")
    .execute();
  const chunks = await db
    .selectFrom("conversation_chunk")
    .select(["copy_id", "seq"])
    .orderBy("copy_id")
    .orderBy("seq")
    .execute();
  return {
    copies: copies.map(({ id }) => id),
    chunks: chunks.map(({ copy_id, seq }) => `${copy_id}/${String(seq)}`),
    blobs: store.keys(),
  };
}

function countBytes(): Promise<number> {
  return new ConversationPruningRepository(db).countBytes(OURS);
}

async function someoneWaitsForALock(): Promise<void> {
  await vi.waitFor(async () => {
    const { rows } = await sql`
      select 1 from pg_locks where not granted`.execute(db);
    expect(rows).not.toEqual([]);
  });
}

async function cutDeletion(): Promise<void> {
  await send();
  await send({ copyId: "copy-2" });
  store.refusals = 1;
  await expect(deleteCopies()).rejects.toThrow("could not be erased");
}

describe("DeleteConversationCopiesCommandHandler", () => {
  it("deletes every copy of the task, rows and blobs, and gives their room back", async () => {
    await send();
    await send({ seq: 1 });
    await send({ copyId: "copy-rewritten" });
    await expect(countBytes()).resolves.toBeGreaterThan(0);

    await deleteCopies();

    await expect(kept()).resolves.toEqual(NOTHING);
    await expect(countBytes()).resolves.toBe(0);
  });

  it("leaves another member's copies, another task's and another organization's", async () => {
    await send();
    await send({ copyId: "of-a-colleague", memberId: "member-2" });
    await send({ copyId: "of-another-org", organizationId: OTHERS });
    await send({ copyId: "of-another-task", taskId: "task-2" });

    await deleteCopies();

    const left = await kept();
    expect(left.copies).toEqual([
      "of-a-colleague",
      "of-another-org",
      "of-another-task",
    ]);
    expect(left.chunks).toHaveLength(3);
    expect(left.blobs).toHaveLength(3);
  });

  it("succeeds with nothing to delete, and when it is asked again", async () => {
    await expect(deleteCopies()).resolves.toBeUndefined();
    await send();
    await deleteCopies();

    await expect(deleteCopies()).resolves.toBeUndefined();

    await expect(kept()).resolves.toEqual(NOTHING);
  });

  it("deletes the row of a copy already emptied by a prune", async () => {
    await send();
    await pruningOf(OURS).prune({
      keep: false,
      maxAgeDays: null,
      maxBytes: null,
      archivedBefore: null,
      grant: null,
    });
    expect((await kept()).copies).toEqual([COPY]);

    await deleteCopies();

    await expect(kept()).resolves.toEqual(NOTHING);
  });

  describe("cut before the blobs are erased", () => {
    it("gives the room of every copy back, erases the other ones, and keeps the row of the one left", async () => {
      await cutDeletion();

      const left = await kept();
      expect(left.copies).toEqual([COPY]);
      expect(left.chunks).toEqual([]);
      expect(left.blobs).toHaveLength(1);
      await expect(countBytes()).resolves.toBe(0);
    });

    it("refuses a chunk of the copy left, first or next", async () => {
      await cutDeletion();

      for (const seq of [0, 1]) {
        await expect(send({ seq })).rejects.toBeInstanceOf(
          ConversationConflictException,
        );
      }

      expect((await kept()).chunks).toEqual([]);
    });

    it("is finished by a later call", async () => {
      await cutDeletion();

      await deleteCopies();

      await expect(kept()).resolves.toEqual(NOTHING);
    });

    it("is finished by the next prune, which leaves the copies of another organization to it", async () => {
      await cutDeletion();
      const limits = {
        keep: true,
        maxAgeDays: null,
        maxBytes: null,
        archivedBefore: null,
        grant: null,
      };

      await pruningOf(OTHERS).prune(limits);
      expect((await kept()).copies).toEqual([COPY]);
      await pruningOf(OURS).prune(limits);

      await expect(kept()).resolves.toEqual(NOTHING);
    });
  });

  describe("when a chunk arrives", () => {
    it.each([
      ["first", 0],
      ["next", 1],
    ])(
      "does not wait for the %s chunk being written, which is then refused and leaves nothing",
      async (_name, seq) => {
        if (seq > 0) {
          await send();
        }
        const gate = new Gate();
        store.putGate = gate;
        const sending = send({ seq });
        await gate.reached;

        await deleteCopies();
        await expect(kept()).resolves.toEqual(NOTHING);
        gate.open();

        await expect(sending).rejects.toBeInstanceOf(
          ConversationConflictException,
        );
        await expect(kept()).resolves.toEqual(NOTHING);
      },
    );

    it("leaves alone a copy begun again since it was listed as being deleted", async () => {
      await send();
      const before = await kept();

      await pruningOf(OURS).deleteCopy(COPY);

      await expect(kept()).resolves.toEqual(before);
      expect(before.blobs).toHaveLength(1);
    });

    it("leaves a copy to delete when the blob that landed after it could not be erased", async () => {
      const gate = new Gate();
      store.putGate = gate;
      const sending = send();
      await gate.reached;
      await deleteCopies();
      store.refusals = 1;
      gate.open();
      await expect(sending).rejects.toBeInstanceOf(
        ConversationConflictException,
      );
      expect((await kept()).copies).toEqual([COPY]);

      await deleteCopies();

      await expect(kept()).resolves.toEqual(NOTHING);
    });

    it("refuses the next chunk of a copy being deleted, and writes nothing of it", async () => {
      await send();
      const gate = new Gate();
      store.deleteGate = gate;
      const deleting = deleteCopies();
      await gate.reached;

      const settled = Promise.allSettled([deleting, send({ seq: 1 })]);
      await someoneWaitsForALock();
      gate.open();

      await expect(settled).resolves.toEqual([
        { status: "fulfilled", value: undefined },
        {
          status: "rejected",
          reason: expect.any(ConversationConflictException),
        },
      ]);

      await expect(kept()).resolves.toEqual(NOTHING);
    });

    it("refuses the next chunk of a deleted copy, and takes a copy begun again from its first chunk whole", async () => {
      await send();
      await deleteCopies();

      await expect(send({ seq: 1 })).rejects.toBeInstanceOf(
        ConversationConflictException,
      );
      await expect(kept()).resolves.toEqual(NOTHING);

      await send({ copyId: "copy-again" });
      await send({ copyId: "copy-again", seq: 1 });

      const again = await kept();
      expect(again.chunks).toEqual(["copy-again/0", "copy-again/1"]);
      expect(again.blobs).toHaveLength(2);
      for (const key of again.blobs) {
        expect(key).toContain(
          copyFolderOf({ organizationId: OURS, copyId: "copy-again" }),
        );
      }
    });
  });
});
