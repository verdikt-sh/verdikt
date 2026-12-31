import { createHash, randomUUIDv7 } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join as joinPath } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { CONVERSATION_COPY_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";
import {
  CONVERSATION_DELETION_FEATURE,
  CONVERSATION_READING_FEATURE,
  CONVERSATION_SIDE_FILES_FEATURE,
} from "@repo/server-contract/protocol";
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

import type { ConversationsTables } from "~/conversations/database/conversations.tables";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  testBlobDir,
  useServerEnvironment,
} from "./server-under-test";
import { type ApplyWaiting, waitingPoliciesOf } from "./storage-fixtures";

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

interface Side {
  copy: string;
  path: string;
  content: Uint8Array;
  file?: string;
  isWhole?: boolean;
}

async function sendBeside(
  client: ServerClient,
  { copy, path, content, file = randomUUIDv7(), isWhole = true }: Side,
): Promise<string> {
  for (const { bytes, ...chunk } of chunksOf(content)) {
    const isLast = chunk.start + bytes.length === content.length;
    await client.conversations.appendSideChunk({
      query: {
        ...chunk,
        copy,
        file,
        path,
        hash: sha256(bytes),
        ...(isLast && isWhole ? { whole: sha256(content) } : {}),
      },
      body: new File([gzipSync(bytes)], "chunk.gz", {
        type: "application/gzip",
      }),
    });
  }
  return file;
}

function chunksOf(file: Uint8Array): Chunk[] {
  const chunks = [];
  for (let start = 0, seq = 0; start < file.length; start += MIB, seq += 1) {
    chunks.push({ seq, start, bytes: file.subarray(start, start + MIB) });
  }
  return chunks;
}

async function sent(
  client: ServerClient,
  { file, ...names }: Partial<Copy> & { file: Uint8Array },
): Promise<Copy> {
  const copy = { ...newCopy(), ...names };
  for (const chunk of chunksOf(file)) {
    await send(client, { ...copy, ...chunk });
  }
  return copy;
}

async function readBack(
  client: ServerClient,
  { copy, chunks }: { copy: string; chunks: number },
): Promise<Buffer> {
  const parts: Buffer[] = [];
  for (let seq = 0; seq < chunks; seq += 1) {
    const { headers, body } = await client.conversations.readChunk({
      copy,
      seq,
    });
    const raw = gunzipSync(Buffer.from(await body.arrayBuffer()));
    expect(sha256(raw)).toBe(headers["x-verdikt-chunk-hash"]);
    parts.push(raw);
  }
  return Buffer.concat(parts);
}

async function refusalOf(
  client: ServerClient,
  copyId: string,
): Promise<string> {
  const error: unknown = await client.conversations
    .readChunk({ copy: copyId, seq: 0 })
    .then(
      () => null,
      (reason: unknown) => reason,
    );
  return JSON.stringify(error);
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

describe("a conversation copied to the server chunk by chunk, read by its author alone", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<ConversationsTables>;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let ownerToken: string;
  let alex: Joined;
  let applyWaiting: ApplyWaiting;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    ({ sessionToken: ownerToken } = await fixtures.signUpOwner(
      serverClient(baseUrl),
    ));
    applyWaiting = await waitingPoliciesOf(app, fixtures);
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

  describe("read back by the member who sent it", () => {
    let altered: string[] = [];

    afterEach(async () => {
      for (const id of altered) {
        await db.deleteFrom("conversation_copy").where("id", "=", id).execute();
      }
      altered = [];
    });

    async function alter(
      { copy }: Copy,
      values: Partial<{
        org_id: string;
        pruned_chunks: number;
        deletion_asked_at: Date;
      }>,
    ): Promise<void> {
      altered.push(copy);
      await db
        .updateTable("conversation_copy")
        .set(values)
        .where("id", "=", copy)
        .execute();
    }

    it("says it offers the reading", async () => {
      const { features } = await alex.client.compatibility.get();

      expect(features).toContain(CONVERSATION_READING_FEATURE);
    });

    it("lists the copy with what the server holds of it, then gives the same bytes chunk by chunk", async () => {
      const file = conversationOf(2 * MIB + 777);
      const copy = await sent(alex.client, { file });

      const { copies, nextCursor } = await alex.client.conversations.listCopies(
        { sessions: [copy.session] },
      );

      expect(nextCursor).toBeNull();
      expect(copies).toEqual([
        {
          id: copy.copy,
          conversation: copy.conversation,
          session: copy.session,
          chunks: 3,
          bytes: file.length,
          complete: true,
          updatedAt: expect.any(String),
        },
      ]);
      const read = await readBack(alex.client, { copy: copy.copy, chunks: 3 });
      expect(read.equals(Buffer.from(file))).toBe(true);
    });

    it("lists a copy still being written as far as it goes, and not the chunk to come", async () => {
      const file = conversationOf(2000);
      const copy = newCopy();
      await send(owner, {
        ...copy,
        seq: 0,
        start: 0,
        bytes: file.subarray(0, 1200),
      });
      const listed = () =>
        owner.conversations.listCopies({ sessions: [copy.session] });

      await expect(listed()).resolves.toMatchObject({
        copies: [{ chunks: 1, bytes: 1200, complete: true }],
      });
      await expect(
        owner.conversations.readChunk({ copy: copy.copy, seq: 1 }),
      ).rejects.toMatchObject({ code: "CONVERSATIONS.NOT_FOUND", status: 404 });

      await send(owner, {
        ...copy,
        seq: 1,
        start: 1200,
        bytes: file.subarray(1200),
      });
      await expect(listed()).resolves.toMatchObject({
        copies: [{ chunks: 2, bytes: 2000, complete: true }],
      });
    });

    it("answers another member, an administrator included, as for a copy that does not exist", async () => {
      const copy = await sent(alex.client, { file: conversationOf(500) });
      const sam = await join({
        baseUrl,
        owner,
        email: "sam.martin@example.com",
      });

      for (const client of [owner, sam.client]) {
        const unknown = await refusalOf(client, randomUUIDv7());
        expect(unknown).toContain("CONVERSATIONS.NOT_FOUND");
        await expect(refusalOf(client, copy.copy)).resolves.toBe(unknown);
        await expect(
          client.conversations.listCopies({ sessions: [copy.session] }),
        ).resolves.toEqual({ copies: [], nextCursor: null });
      }
    });

    it("gives nothing of another organization, even to the same member id", async () => {
      const copy = await sent(alex.client, { file: conversationOf(500) });
      await alter(copy, { org_id: "another-organization" });

      await expect(
        alex.client.conversations.listCopies({ sessions: [copy.session] }),
      ).resolves.toEqual({ copies: [], nextCursor: null });
      await expect(
        alex.client.conversations.readChunk({ copy: copy.copy, seq: 0 }),
      ).rejects.toMatchObject({ code: "CONVERSATIONS.NOT_FOUND" });
    });

    it("refuses someone signed out", async () => {
      const copy = await sent(owner, { file: conversationOf(100) });
      const { conversations } = serverClient(baseUrl);
      const refusal = { code: "AUTH.UNAUTHORIZED", status: 401 };

      await expect(
        conversations.listCopies({ sessions: [copy.session] }),
      ).rejects.toMatchObject(refusal);
      await expect(
        conversations.readChunk({ copy: copy.copy, seq: 0 }),
      ).rejects.toMatchObject(refusal);
    });

    it("says a pruned copy is not complete, and which of its chunks are gone", async () => {
      const copy = await sent(alex.client, { file: conversationOf(MIB + 500) });
      await db
        .deleteFrom("conversation_chunk")
        .where("copy_id", "=", copy.copy)
        .where("seq", "=", 0)
        .execute();
      await alter(copy, { pruned_chunks: 1 });

      await expect(
        alex.client.conversations.listCopies({ sessions: [copy.session] }),
      ).resolves.toMatchObject({
        copies: [{ chunks: 2, bytes: MIB + 500, complete: false }],
      });
      await expect(
        alex.client.conversations.readChunk({ copy: copy.copy, seq: 0 }),
      ).rejects.toMatchObject({
        code: "CONVERSATIONS.CHUNK_GONE",
        status: 410,
      });
      await expect(
        alex.client.conversations.readChunk({ copy: copy.copy, seq: 1 }),
      ).resolves.toBeDefined();
    });

    it("says a chunk whose blob is missing is gone", async () => {
      const copy = await sent(alex.client, { file: conversationOf(500) });
      const [blob] = await blobsOf(copy.copy);
      await rm(blob ?? "");

      await expect(
        alex.client.conversations.readChunk({ copy: copy.copy, seq: 0 }),
      ).rejects.toMatchObject({ code: "CONVERSATIONS.CHUNK_GONE" });
    });

    it("neither lists nor gives a copy being deleted", async () => {
      const copy = await sent(alex.client, { file: conversationOf(500) });
      await alter(copy, { deletion_asked_at: new Date() });

      await expect(
        alex.client.conversations.listCopies({ sessions: [copy.session] }),
      ).resolves.toEqual({ copies: [], nextCursor: null });
      await expect(
        alex.client.conversations.readChunk({ copy: copy.copy, seq: 0 }),
      ).rejects.toMatchObject({ code: "CONVERSATIONS.NOT_FOUND" });
    });

    it("pages the copies of the sessions asked, the newest first, none twice nor left out", async () => {
      const session = randomUUIDv7();
      const other = randomUUIDv7();
      const file = conversationOf(50);
      const mine: string[] = [];
      for (const names of [{ session }, { session: other }, { session }]) {
        mine.push((await sent(alex.client, { file, ...names })).copy);
      }
      await sent(alex.client, { file });
      const ask = (cursor?: string) =>
        alex.client.conversations.listCopies({
          sessions: [session, other],
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        });

      const first = await ask();
      await sent(alex.client, { file, session });
      const second = await ask(first.nextCursor ?? undefined);

      expect(first.copies.map(({ id }) => id)).toEqual([mine[2], mine[1]]);
      expect(second.copies.map(({ id }) => id)).toEqual([mine[0]]);
      expect(second.nextCursor).toBeNull();
    });
  });

  describe("with the files its agent keeps beside it", () => {
    const PATH = "subagents/agent-1.jsonl";

    it("says it keeps them", async () => {
      const { features } = await alex.client.compatibility.get();

      expect(features).toContain(CONVERSATION_SIDE_FILES_FEATURE);
    });

    it("gives each back whole to the member who sent it, apart from the conversations", async () => {
      const main = await sent(alex.client, { file: conversationOf(500) });
      const content = conversationOf(MIB + 700);

      const file = await sendBeside(alex.client, {
        copy: main.copy,
        path: PATH,
        content,
      });

      await expect(
        alex.client.conversations.listSideFiles({ copy: main.copy }),
      ).resolves.toEqual({
        files: [
          {
            id: file,
            path: PATH,
            chunks: 2,
            bytes: content.length,
            hash: sha256(content),
            complete: true,
          },
        ],
        nextCursor: null,
      });
      const back = await readBack(alex.client, { copy: file, chunks: 2 });
      expect(back.equals(content)).toBe(true);
      const { copies } = await alex.client.conversations.listCopies({
        sessions: [main.session],
      });
      expect(copies.map(({ id }) => id)).toEqual([main.copy]);
    });

    it("is not listed before its last chunk, then takes the place of the version before", async () => {
      const main = await sent(alex.client, { file: conversationOf(500) });
      const first = await sendBeside(alex.client, {
        copy: main.copy,
        path: PATH,
        content: conversationOf(300),
      });
      const second = randomUUIDv7();
      const next = {
        copy: main.copy,
        path: PATH,
        file: second,
        content: conversationOf(400),
      };
      const listed = async () =>
        (
          await alex.client.conversations.listSideFiles({ copy: main.copy })
        ).files.map(({ id }) => id);

      await sendBeside(alex.client, { ...next, isWhole: false });
      await expect(listed()).resolves.toEqual([first]);
      await sendBeside(alex.client, next);

      await expect(listed()).resolves.toEqual([second]);
      expect(await refusalOf(alex.client, first)).toContain(
        "CONVERSATIONS.NOT_FOUND",
      );
    });

    it("answers another member, an administrator included, as for a copy that does not exist", async () => {
      const main = await sent(alex.client, { file: conversationOf(500) });
      const content = conversationOf(300);
      const file = await sendBeside(alex.client, {
        copy: main.copy,
        path: PATH,
        content,
      });
      const missing = randomUUIDv7();

      const refusals = await Promise.all(
        [main.copy, missing].map((copy) =>
          owner.conversations.listSideFiles({ copy }).then(
            () => null,
            (reason: unknown) => JSON.stringify(reason),
          ),
        ),
      );

      expect(refusals[0]).toContain("CONVERSATIONS.NOT_FOUND");
      expect(refusals[0]).toBe(refusals[1]);
      expect(await refusalOf(owner, file)).toBe(
        await refusalOf(owner, missing),
      );
      await expect(
        sendBeside(owner, { copy: main.copy, path: PATH, content }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        sendBeside(owner, { copy: main.copy, path: PATH, content, file }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it.each(["/etc/passwd", "../other.jsonl", "a/../../b", "a//b", "a\\b"])(
      "refuses the path %s",
      async (path) => {
        const main = await sent(alex.client, { file: conversationOf(500) });

        await expect(
          sendBeside(alex.client, {
            copy: main.copy,
            path,
            content: conversationOf(10),
          }),
        ).rejects.toMatchObject({ status: 400 });
      },
    );

    it("leaves with the copies of its task", async () => {
      const main = await sent(alex.client, { file: conversationOf(500) });
      const file = await sendBeside(alex.client, {
        copy: main.copy,
        path: PATH,
        content: conversationOf(300),
      });
      expect(await blobsOf(file)).toHaveLength(1);

      await alex.client.conversations.deleteCopies({ taskId: main.task });

      expect(await blobsOf(file)).toEqual([]);
      await expect(
        db
          .selectFrom("conversation_copy")
          .select("id")
          .where("id", "in", [main.copy, file])
          .execute(),
      ).resolves.toEqual([]);
    });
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

  it("lets a member mark the copies only the server still has, their own only", async () => {
    const [mine, theirs] = [newCopy(), newCopy()];
    const first = { seq: 0, start: 0, bytes: conversationOf(500) };
    await send(owner, { ...mine, ...first });
    await send(alex.client, { ...theirs, ...first });
    const copyIds = [mine.copy, theirs.copy];
    const marked = async () => {
      const rows = await db
        .selectFrom("conversation_copy")
        .select("id")
        .where("id", "in", copyIds)
        .where("moved_at", "is not", null)
        .execute();
      return rows.map(({ id }) => id);
    };

    await expect(
      owner.conversations.markMoved({ copyIds, isMoved: true }),
    ).resolves.toEqual({ copyIds: [mine.copy] });
    await expect(marked()).resolves.toEqual([mine.copy]);

    await owner.conversations.markMoved({ copyIds, isMoved: false });
    await expect(marked()).resolves.toEqual([]);
  });

  it("answers stored for the chunks sent again after a prune, and restores nothing under the same copy", async () => {
    const copy = newCopy();
    const first = { seq: 0, start: 0, bytes: conversationOf(500) };
    await send(owner, { ...copy, ...first });
    const { ConversationPruningService } =
      await import("~/conversations/conversation-pruning.service");
    await sql`
      insert into task (id, org_id, owner, visibility, title, repo_name,
        position, state, created_at, updated_at, archived_at)
      select ${copy.task}, org_id, owner, 'organization', 'Archived',
        'shop', 1, 'on', now(), now(), now() - interval '1 day'
      from conversation_copy where id = ${copy.copy}`.execute(db);
    await app.get(ConversationPruningService, { strict: false }).prune({
      keep: true,
      maxAgeDays: null,
      maxBytes: null,
      archivedBefore: new Date(),
      grant: null,
    });
    expect(await blobsOf(copy.copy)).toEqual([]);

    await expect(send(owner, { ...copy, ...first })).resolves.toEqual({
      stored: true,
    });
    expect(await blobsOf(copy.copy)).toEqual([]);

    const again = { ...copy, copy: randomUUIDv7() };
    await send(owner, { ...again, ...first });
    expect(await blobsOf(again.copy)).toHaveLength(1);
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
      await fullOwner.sync.pull({ after: 0 });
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

    it("refuses that the comments stop once full, naming why", async () => {
      await expect(
        owner.storage.setPolicy({
          kind: "comments",
          keep: true,
          maxAgeDays: null,
          maxBytes: 1_000,
          whenFull: "stop",
          confirmed: true,
          revision: 1,
        }),
      ).rejects.toMatchObject({ code: "STORAGE.STOP_REFUSED", status: 400 });
    });

    it("turns the conversations off once the change waited: what is stored leaves, what arrives is accepted and not written", async () => {
      const kept = newCopy();
      const first = conversationOf(500);
      await send(owner, { ...kept, seq: 0, start: 0, bytes: first });

      await expect(
        owner.storage.setPolicy({ ...off, confirmed: true, revision: 1 }),
      ).resolves.toEqual({ revision: 2, effectiveAt: expect.any(String) });
      expect(await blobsOf(kept.copy)).toHaveLength(1);
      await applyWaiting();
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
