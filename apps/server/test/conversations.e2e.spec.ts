import { createHash, randomUUIDv7 } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join as joinPath } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { CONVERSATION_COPY_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";
import { CONVERSATION_DELETION_FEATURE } from "@repo/server-contract/protocol";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ConversationsTables } from "~/conversations/database/conversations.tables";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  testBlobDir,
  useServerEnvironment,
} from "./server-under-test";

const MIB = 1024 * 1024;

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

function conversationOf(bytes: number): Uint8Array {
  const lines: string[] = [];
  let length = 0;
  for (let turn = 0; length < bytes; turn += 1) {
    const line = `${JSON.stringify({ type: "assistant", turn, text: `step ${turn} of the plan ${"·".repeat(turn % 97)}` })}\n`;
    lines.push(line);
    length += Buffer.byteLength(line);
  }
  return new Uint8Array(Buffer.from(lines.join("")).subarray(0, bytes));
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

interface Copy {
  copy: string;
  conversation: string;
  session: string;
  task: string;
}

function newCopy(): Copy {
  return {
    copy: randomUUIDv7(),
    conversation: randomUUIDv7(),
    session: randomUUIDv7(),
    task: randomUUIDv7(),
  };
}

interface Chunk {
  seq: number;
  start: number;
  bytes: Uint8Array;
}

function send(
  client: ServerClient,
  { bytes, ...query }: Copy & Chunk,
): Promise<{ stored: boolean }> {
  return client.conversations.appendChunk({
    query: { ...query, hash: sha256(bytes) },
    body: new File([gzipSync(bytes)], "chunk.gz", {
      type: "application/gzip",
    }),
  });
}

function chunksOf(file: Uint8Array): Chunk[] {
  const chunks = [];
  for (let start = 0, seq = 0; start < file.length; start += MIB, seq += 1) {
    chunks.push({ seq, start, bytes: file.subarray(start, start + MIB) });
  }
  return chunks;
}

async function namesIn(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function blobsOf(copyId: string): Promise<string[]> {
  const root = joinPath(testBlobDir(), "conversations");
  const organizations = await readdir(root);
  const folders = await Promise.all(
    organizations.map(async (organization) =>
      (await namesIn(joinPath(root, organization, copyId)))
        .filter((name) => !name.endsWith(".tmp"))
        .map((name) => joinPath(root, organization, copyId, name)),
    ),
  );
  return folders
    .flat()
    .toSorted(
      (left, right) =>
        Number(left.split("/").at(-1)?.split("_")[0]) -
        Number(right.split("/").at(-1)?.split("_")[0]),
    );
}

describe("a conversation copied to the server chunk by chunk, read by no one", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<ConversationsTables>;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let ownerToken: string;
  let alex: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    ({ sessionToken: ownerToken } = await fixtures.signUpOwner(
      serverClient(baseUrl),
    ));
    owner = serverClient(baseUrl, ownerToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    db = new Kysely<ConversationsTables>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: container.getConnectionUri() }),
      }),
    });
  });

  afterAll(async () => {
    await db?.destroy();
    await app?.close();
    await container?.stop();
  });

  it("refuses a chunk from someone signed out", async () => {
    await expect(
      send(serverClient(baseUrl), {
        ...newCopy(),
        seq: 0,
        start: 0,
        bytes: conversationOf(100),
      }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("keeps each chunk as gzip, so that the chunks of a copy put end to end give the conversation back", async () => {
    const file = conversationOf(2 * MIB + 12_345);
    const copy = newCopy();

    for (const chunk of chunksOf(file)) {
      await expect(send(owner, { ...copy, ...chunk })).resolves.toEqual({
        stored: true,
      });
    }

    const blobs = await blobsOf(copy.copy);
    expect(blobs).toHaveLength(3);
    const unzipped = await Promise.all(
      blobs.map(async (path) => gunzipSync(await readFile(path))),
    );
    expect(Buffer.concat(unzipped).equals(Buffer.from(file))).toBe(true);
    await expect(
      db
        .selectFrom("conversation_copy")
        .select([
          "owner",
          "task_id",
          "session_id",
          "conversation_id",
          "chunks",
          "raw_bytes",
        ])
        .where("id", "=", copy.copy)
        .execute(),
    ).resolves.toEqual([
      {
        owner: expect.any(String),
        task_id: copy.task,
        session_id: copy.session,
        conversation_id: copy.conversation,
        chunks: 3,
        raw_bytes: file.length,
      },
    ]);
    await expect(
      db
        .selectFrom("conversation_chunk")
        .select(["seq", "start", "raw_size", "hash"])
        .where("copy_id", "=", copy.copy)
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual(
      chunksOf(file).map(({ seq, start, bytes }) => ({
        seq,
        start,
        raw_size: bytes.length,
        hash: sha256(bytes),
      })),
    );
  });

  it("answers a chunk sent again as stored and keeps nothing more", async () => {
    const file = conversationOf(3000);
    const copy = newCopy();
    await send(owner, { ...copy, seq: 0, start: 0, bytes: file });

    await expect(
      send(owner, { ...copy, seq: 0, start: 0, bytes: file }),
    ).resolves.toEqual({ stored: true });

    expect(await blobsOf(copy.copy)).toHaveLength(1);
    await expect(
      db
        .selectFrom("conversation_copy")
        .select(["chunks", "raw_bytes"])
        .where("id", "=", copy.copy)
        .execute(),
    ).resolves.toEqual([{ chunks: 1, raw_bytes: 3000 }]);
  });

  it("refuses a gap, a wrong start and another member's copy as a conflict", async () => {
    const file = conversationOf(3000);
    const copy = newCopy();
    await send(owner, {
      ...copy,
      seq: 0,
      start: 0,
      bytes: file.subarray(0, 1000),
    });

    for (const refused of [
      () =>
        send(owner, {
          ...copy,
          seq: 2,
          start: 1000,
          bytes: file.subarray(1000),
        }),
      () =>
        send(owner, {
          ...copy,
          seq: 1,
          start: 999,
          bytes: file.subarray(1000),
        }),
      () =>
        send(alex.client, {
          ...copy,
          seq: 1,
          start: 1000,
          bytes: file.subarray(1000),
        }),
    ]) {
      await expect(refused()).rejects.toMatchObject({
        code: "CONVERSATIONS.CONFLICT",
        status: 409,
      });
    }
    expect(await blobsOf(copy.copy)).toHaveLength(1);
  });

  it("refuses a chunk that takes the conversation past 256 MiB, keeping nothing of it", async () => {
    const file = conversationOf(3000);
    const copy = newCopy();
    await send(owner, { ...copy, seq: 0, start: 0, bytes: file });
    const nearlyFull = CONVERSATION_COPY_LARGEST_BYTES - 10;
    await db
      .updateTable("conversation_copy")
      .set({ raw_bytes: nearlyFull })
      .where("id", "=", copy.copy)
      .execute();

    await expect(
      send(owner, {
        ...copy,
        seq: 1,
        start: nearlyFull,
        bytes: conversationOf(11),
      }),
    ).rejects.toMatchObject({
      code: "CONVERSATIONS.TOO_LARGE",
      status: 400,
    });
    expect(await blobsOf(copy.copy)).toHaveLength(1);
  });

  it("refuses bytes that do not have the hash they were sent under", async () => {
    const copy = newCopy();

    await expect(
      owner.conversations.appendChunk({
        query: { ...copy, seq: 0, start: 0, hash: "0".repeat(64) },
        body: new File([gzipSync(conversationOf(100))], "chunk.gz"),
      }),
    ).rejects.toMatchObject({
      code: "CONVERSATIONS.HASH_MISMATCH",
      status: 400,
    });
  });

  it("offers no way to read a conversation back", async () => {
    const copy = newCopy();
    await send(owner, {
      ...copy,
      seq: 0,
      start: 0,
      bytes: conversationOf(500),
    });

    for (const path of [
      "/conversations/chunks",
      `/conversations/chunks?copy=${copy.copy}`,
      "/conversations",
      `/conversations/${copy.copy}`,
      `/conversations/${copy.copy}/chunks/0`,
    ]) {
      const response = await fetch(`${baseUrl}${SERVER_API_PREFIX}${path}`, {
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect([path, response.status]).toEqual([path, 404]);
    }
  });

  it("hands no part of a conversation to a pull", async () => {
    const copy = newCopy();
    await send(owner, {
      ...copy,
      seq: 0,
      start: 0,
      bytes: conversationOf(500),
    });

    for (const client of [owner, alex.client]) {
      const pulled = JSON.stringify(
        await client.sync.pull({ after: 0, limit: 1000 }),
      );
      expect(pulled).not.toContain(copy.copy);
      expect(pulled).not.toContain(copy.conversation);
      expect(pulled).not.toContain(copy.session);
    }
  });

  it("deletes the copies a member holds of one task, and no other", async () => {
    const mine = newCopy();
    const rewritten = { ...newCopy(), task: mine.task };
    const elsewhere = newCopy();
    const theirs = { ...newCopy(), task: mine.task };
    const first = { seq: 0, start: 0, bytes: conversationOf(500) };
    for (const copy of [mine, rewritten, elsewhere]) {
      await send(owner, { ...copy, ...first });
    }
    await send(alex.client, { ...theirs, ...first });

    await expect(
      owner.conversations.deleteCopies({ taskId: mine.task }),
    ).resolves.toEqual({});

    for (const { copy } of [mine, rewritten]) {
      expect(await blobsOf(copy)).toEqual([]);
    }
    for (const { copy } of [elsewhere, theirs]) {
      expect(await blobsOf(copy)).toHaveLength(1);
    }
    const rows = await db
      .selectFrom("conversation_copy")
      .select("id")
      .where("task_id", "=", mine.task)
      .execute();
    expect(rows).toEqual([{ id: theirs.copy }]);
    await expect(
      owner.conversations.deleteCopies({ taskId: mine.task }),
    ).resolves.toEqual({});
  });

  async function storedBytes(): Promise<number> {
    const rows = await db
      .selectFrom("conversation_copy")
      .select("stored_bytes")
      .execute();
    return rows.reduce((total, row) => total + row.stored_bytes, 0);
  }

  describe("on a server started for the first time above its cap", () => {
    let full: NestExpressApplication;
    let fullOwner: ServerClient;
    let storedBefore: number;

    beforeAll(async () => {
      storedBefore = await storedBytes();
      await sql`delete from storage_policy`.execute(db);
      useServerEnvironment(container.getConnectionUri(), {
        VERDIKT_CONVERSATIONS_MAX_GB: "0.000001",
      });
      const started = await startServer();
      full = started.app;
      fullOwner = serverClient(started.baseUrl, ownerToken);
    });

    afterAll(async () => {
      await full?.close();
    });

    it("deletes nothing, though far above it", async () => {
      expect(storedBefore).toBeGreaterThan(10_000);
      await expect(storedBytes()).resolves.toBe(storedBefore);
    });

    it("stores a new chunk, and removes the oldest by about what arrived, never down to the cap", async () => {
      const copy = newCopy();

      await expect(
        send(fullOwner, {
          ...copy,
          seq: 0,
          start: 0,
          bytes: conversationOf(500),
        }),
      ).resolves.toEqual({ stored: true });

      expect(await blobsOf(copy.copy)).toHaveLength(1);
      const stored = await storedBytes();
      expect(stored).toBeLessThanOrEqual(storedBefore);
      expect(stored).toBeGreaterThan(1_000);
    });
  });

  describe("once an administrator sets what the server keeps", () => {
    const off = {
      kind: "conversations",
      keep: false,
      maxAgeDays: null,
      maxBytes: null,
    } as const;

    it("refuses a member the preview and the change", async () => {
      const refusal = { code: "AUTH.FORBIDDEN", status: 403 };

      await expect(
        alex.client.storage.previewPolicy(off),
      ).rejects.toMatchObject(refusal);
      await expect(
        alex.client.storage.setPolicy({ ...off, confirmed: true, revision: 1 }),
      ).rejects.toMatchObject(refusal);
    });

    it("refuses what deletes without a confirmation, or over a stale revision, deleting nothing", async () => {
      const before = await storedBytes();
      const preview = await owner.storage.previewPolicy(off);
      expect(preview).toMatchObject({ bytes: before, revision: 1 });

      await expect(
        owner.storage.setPolicy({ ...off, confirmed: false, revision: 1 }),
      ).rejects.toMatchObject({
        code: "STORAGE.CONFIRMATION_NEEDED",
        status: 409,
      });
      await expect(
        owner.storage.setPolicy({ ...off, confirmed: true, revision: 0 }),
      ).rejects.toMatchObject({ code: "STORAGE.POLICY_CHANGED", status: 409 });

      await expect(storedBytes()).resolves.toBe(before);
    });

    it("turns the conversations off: what is stored leaves, what arrives is accepted and not written", async () => {
      const kept = newCopy();
      const first = conversationOf(500);
      await send(owner, { ...kept, seq: 0, start: 0, bytes: first });

      await expect(
        owner.storage.setPolicy({ ...off, confirmed: true, revision: 1 }),
      ).resolves.toEqual({ revision: 2 });
      await vi.waitFor(async () => {
        expect(await storedBytes()).toBe(0);
        expect(await blobsOf(kept.copy)).toEqual([]);
      });

      await expect(
        send(owner, {
          ...kept,
          seq: 1,
          start: first.length,
          bytes: conversationOf(300),
        }),
      ).resolves.toEqual({ stored: true });
      expect(await blobsOf(kept.copy)).toEqual([]);
    });

    it("no longer announces the copy of conversations, whatever the variable says", async () => {
      const { features } = await owner.compatibility.get();

      expect(features).not.toContain("conversations");
    });

    it("still offers a member the deletion of the copies it keeps", async () => {
      const { features } = await alex.client.compatibility.get();
      expect(features).toContain(CONVERSATION_DELETION_FEATURE);
      const left = newCopy();
      await send(alex.client, {
        ...left,
        seq: 0,
        start: 0,
        bytes: conversationOf(100),
      });

      await alex.client.conversations.deleteCopies({ taskId: left.task });

      await expect(
        db
          .selectFrom("conversation_copy")
          .select("id")
          .where("id", "=", left.copy)
          .execute(),
      ).resolves.toEqual([]);
    });
  });
});
