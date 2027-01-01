import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ConversationChunkUpload,
  ServerApiPort,
  SessionKey,
  SideFileChunkUpload,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["conversations", "conversation-side-files"],
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
    { email: "sam@northwind.dev", password: "battery-staple", role: "member" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

const OTHER_SIGN_IN = {
  ...SIGN_IN,
  email: "sam@northwind.dev",
  password: "battery-staple",
};

const COPY_ID = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const OTHER_COPY_ID = "0190a3c2-7b1e-7c00-8000-0000000000a2";
const THIRD_COPY_ID = "0190a3c2-7b1e-7c00-8000-0000000000a3";
const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d2";
const SESSION_ID = "0190a3c2-7b1e-7c00-9000-0000000000b1";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";
const CONVERSATION_ID = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const FIRST = new TextEncoder().encode('{"type":"user"}\n');
const SECOND = new TextEncoder().encode('{"type":"assistant"}\n');

function chunkOf(
  raw: Uint8Array,
  { seq, start }: { seq: number; start: number },
): ConversationChunkUpload {
  return {
    copyId: COPY_ID,
    conversationId: CONVERSATION_ID,
    sessionId: SESSION_ID,
    taskId: TASK_ID,
    seq,
    start,
    hash: createHash("sha256").update(raw).digest("hex"),
    gzip: new Uint8Array(gzipSync(raw)),
  };
}

const STORED = { ok: true, value: null };

function refusedFor(reason: string): unknown {
  return { ok: false, failure: "refused", reason };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the conversations half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let api: ServerApiPort;
    let origin: string;
    let session: SessionKey;

    async function signIn(input: typeof SIGN_IN): Promise<SessionKey> {
      const signedIn = await api.signIn(origin, input);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      return { origin, token: signedIn.value.token };
    }

    async function script(changes: Partial<FakeServerScriptInput>) {
      await writeFile(file, JSON.stringify({ ...SCRIPT, ...changes }));
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      file = join(directory, "test-server.json");
      await script({});
      const reached = await reach(file);
      api = reached.api();
      origin = reached.origin;
      session = await signIn(SIGN_IN);
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("stores the chunks of a copy in turn, and takes a replay of one it holds as stored", async () => {
      const first = chunkOf(FIRST, { seq: 0, start: 0 });

      expect(await api.conversationUploads.putChunk(session, first)).toEqual(
        STORED,
      );
      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(SECOND, { seq: 1, start: FIRST.length }),
        ),
      ).toEqual(STORED);
      expect(await api.conversationUploads.putChunk(session, first)).toEqual(
        STORED,
      );
    });

    it("refuses a chunk whose bytes do not match its hash", async () => {
      const chunk = chunkOf(FIRST, { seq: 0, start: 0 });

      expect(
        await api.conversationUploads.putChunk(session, {
          ...chunk,
          hash: "0".repeat(64),
        }),
      ).toEqual(refusedFor("hash-mismatch"));
    });

    it("refuses a chunk larger than a chunk may be", async () => {
      const raw = new Uint8Array(CONVERSATION_CHUNK_LARGEST_BYTES + 1);

      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(raw, { seq: 0, start: 0 }),
        ),
      ).toEqual(refusedFor("too-large"));
    });

    it("refuses a chunk out of turn, a different chunk at a held seq and another member's copy", async () => {
      await api.conversationUploads.putChunk(
        session,
        chunkOf(FIRST, { seq: 0, start: 0 }),
      );
      const other = await signIn(OTHER_SIGN_IN);

      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(SECOND, { seq: 2, start: FIRST.length }),
        ),
      ).toEqual(refusedFor("conflict"));
      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(SECOND, { seq: 0, start: 0 }),
        ),
      ).toEqual(refusedFor("conflict"));
      expect(
        await api.conversationUploads.putChunk(
          other,
          chunkOf(SECOND, { seq: 1, start: FIRST.length }),
        ),
      ).toEqual(refusedFor("conflict"));
    });

    it("refuses a chunk once the organisation's store is full", async () => {
      await script({ conversationsMaxBytes: 0 });

      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(FIRST, { seq: 0, start: 0 }),
        ),
      ).toEqual(refusedFor("store-full"));
    });

    it("deletes every copy a member holds of a task, theirs alone, and takes no more chunk of them", async () => {
      const first = chunkOf(FIRST, { seq: 0, start: 0 });
      const other = await signIn(OTHER_SIGN_IN);
      const theirs = { ...first, copyId: OTHER_COPY_ID };
      const elsewhere = {
        ...first,
        copyId: THIRD_COPY_ID,
        taskId: OTHER_TASK_ID,
      };
      await api.conversationUploads.putChunk(session, first);
      await api.conversationUploads.putChunk(session, elsewhere);
      await api.conversationUploads.putChunk(other, theirs);

      expect(
        await api.conversationUploads.deleteCopies(session, TASK_ID),
      ).toEqual(STORED);
      expect(
        await api.conversationUploads.deleteCopies(session, TASK_ID),
      ).toEqual(STORED);

      const second = chunkOf(SECOND, { seq: 1, start: FIRST.length });
      expect(await api.conversationUploads.putChunk(session, second)).toEqual(
        refusedFor("conflict"),
      );
      expect(
        await api.conversationUploads.putChunk(other, {
          ...second,
          copyId: OTHER_COPY_ID,
        }),
      ).toEqual(STORED);
      expect(
        await api.conversationUploads.putChunk(session, {
          ...second,
          copyId: THIRD_COPY_ID,
          taskId: OTHER_TASK_ID,
        }),
      ).toEqual(STORED);
    });

    it("deletes nothing for a session it does not know, nor while the server is out of reach", async () => {
      expect(
        await api.conversationUploads.deleteCopies(
          { origin, token: "unknown" },
          TASK_ID,
        ),
      ).toEqual({ ok: false, failure: "unauthorized" });
      await script({ answers: "unreachable" });

      expect(
        await api.conversationUploads.deleteCopies(session, TASK_ID),
      ).toEqual({
        ok: false,
        failure: "unreachable",
      });
    });

    it("marks a member's own copies as moved, and names only those it marked", async () => {
      await api.conversationUploads.putChunk(
        session,
        chunkOf(FIRST, { seq: 0, start: 0 }),
      );
      const other = await signIn(OTHER_SIGN_IN);
      const copyIds = [COPY_ID, OTHER_COPY_ID];

      for (const isMoved of [true, false]) {
        expect(
          await api.conversationCopies.markMoved(session, { copyIds, isMoved }),
        ).toEqual({ ok: true, value: [COPY_ID] });
      }
      expect(
        await api.conversationCopies.markMoved(other, {
          copyIds,
          isMoved: true,
        }),
      ).toEqual({ ok: true, value: [] });
    });

    it("lists a member's copies of the sessions asked, page after page, and gives each chunk as it was sent", async () => {
      const first = chunkOf(FIRST, { seq: 0, start: 0 });
      const second = chunkOf(SECOND, { seq: 1, start: FIRST.length });
      await api.conversationUploads.putChunk(session, first);
      await api.conversationUploads.putChunk(session, second);
      for (const copyId of [OTHER_COPY_ID, THIRD_COPY_ID]) {
        await api.conversationUploads.putChunk(session, { ...first, copyId });
      }

      const window = { sessionIds: [SESSION_ID], cursor: null };
      const page = await api.conversationCopies.list(session, window);
      if (!page.ok) throw new Error("the list was refused");
      const { copies, nextCursor } = page.value;
      expect(copies.map(({ id }) => id)).toEqual([
        THIRD_COPY_ID,
        OTHER_COPY_ID,
      ]);
      expect(
        await api.conversationCopies.list(session, {
          ...window,
          cursor: nextCursor,
        }),
      ).toEqual({
        ok: true,
        value: {
          nextCursor: null,
          copies: [
            {
              id: COPY_ID,
              conversationId: CONVERSATION_ID,
              sessionId: SESSION_ID,
              chunks: 2,
              bytes: FIRST.length + SECOND.length,
              complete: true,
              updatedAt: expect.any(String),
            },
          ],
        },
      });
      expect(
        await api.conversationCopies.readChunk(session, {
          copyId: COPY_ID,
          seq: 1,
        }),
      ).toEqual({ ok: true, value: { hash: second.hash, gzip: second.gzip } });
    });

    it("answers another member as for a copy that does not exist", async () => {
      await api.conversationUploads.putChunk(
        session,
        chunkOf(FIRST, { seq: 0, start: 0 }),
      );
      const other = await signIn(OTHER_SIGN_IN);

      expect(
        await api.conversationCopies.list(other, {
          sessionIds: [SESSION_ID],
          cursor: null,
        }),
      ).toEqual({ ok: true, value: { copies: [], nextCursor: null } });
      for (const copyId of [COPY_ID, OTHER_COPY_ID]) {
        expect(
          await api.conversationCopies.readChunk(other, { copyId, seq: 0 }),
        ).toEqual(refusedFor("copy-gone"));
      }
    });

    const listed = (key: SessionKey): Promise<unknown> =>
      api.conversationCopies.listSides(key, {
        copyId: COPY_ID,
        cursor: null,
      });

    describe("beside a conversation", () => {
      const FILE_ID = "0190a3c2-7b1e-7c00-8000-0000000000f1";
      const NEWER_FILE_ID = "0190a3c2-7b1e-7c00-8000-0000000000f2";
      const PATH = "subagents/agent-a1.jsonl";
      const WHOLE = "a".repeat(64);

      function sideOf(
        raw: Uint8Array,
        changes: Partial<SideFileChunkUpload> = {},
      ): SideFileChunkUpload {
        return {
          copyId: COPY_ID,
          fileId: FILE_ID,
          path: PATH,
          seq: 0,
          start: 0,
          hash: createHash("sha256").update(raw).digest("hex"),
          wholeHash: WHOLE,
          gzip: new Uint8Array(gzipSync(raw)),
          ...changes,
        };
      }

      it("lists a file once its last chunk arrived, gives it back, and keeps its newest version alone", async () => {
        await api.conversationUploads.putChunk(
          session,
          chunkOf(FIRST, { seq: 0, start: 0 }),
        );
        const { appendSide, listSides, readChunk } = {
          appendSide: (chunk: SideFileChunkUpload) =>
            api.conversationCopies.appendSide(session, chunk),
          listSides: () => listed(session),
          readChunk: (copyId: string) =>
            api.conversationCopies.readChunk(session, { copyId, seq: 0 }),
        };
        const first = sideOf(FIRST, { wholeHash: null });

        expect(await appendSide(first)).toEqual(STORED);
        expect(await listSides()).toEqual({
          ok: true,
          value: { files: [], nextCursor: null },
        });
        const last = sideOf(SECOND, { seq: 1, start: FIRST.length });
        expect(await appendSide(last)).toEqual(STORED);
        expect(await appendSide(last)).toEqual(STORED);
        const agent = {
          id: FILE_ID,
          path: PATH,
          chunks: 2,
          bytes: FIRST.length + SECOND.length,
          hash: WHOLE,
          complete: true,
        };
        expect(await listSides()).toEqual({
          ok: true,
          value: { files: [agent], nextCursor: null },
        });
        expect(await readChunk(FILE_ID)).toEqual({
          ok: true,
          value: { hash: first.hash, gzip: first.gzip },
        });

        await appendSide(sideOf(FIRST, { fileId: NEWER_FILE_ID }));
        expect(await listSides()).toEqual({
          ok: true,
          value: {
            files: [
              { ...agent, id: NEWER_FILE_ID, chunks: 1, bytes: FIRST.length },
            ],
            nextCursor: null,
          },
        });
        expect(await readChunk(FILE_ID)).toEqual(refusedFor("copy-gone"));
      });

      it("is never listed among the copies of its session", async () => {
        await api.conversationUploads.putChunk(
          session,
          chunkOf(FIRST, { seq: 0, start: 0 }),
        );
        await api.conversationCopies.appendSide(session, sideOf(SECOND));

        expect(
          await api.conversationCopies.list(session, {
            sessionIds: [SESSION_ID],
            cursor: null,
          }),
        ).toMatchObject({ ok: true, value: { copies: [{ id: COPY_ID }] } });
      });

      it("needs a copy of the member's own", async () => {
        expect(
          await api.conversationCopies.appendSide(session, sideOf(FIRST)),
        ).toEqual(refusedFor("conflict"));
        expect(await listed(session)).toEqual(refusedFor("copy-gone"));
        await api.conversationUploads.putChunk(
          session,
          chunkOf(FIRST, { seq: 0, start: 0 }),
        );
        await api.conversationCopies.appendSide(session, sideOf(SECOND));
        const other = await signIn(OTHER_SIGN_IN);

        expect(
          await api.conversationCopies.appendSide(
            other,
            sideOf(FIRST, { fileId: NEWER_FILE_ID }),
          ),
        ).toEqual(refusedFor("conflict"));
        expect(await listed(other)).toEqual(refusedFor("copy-gone"));
        expect(
          await api.conversationCopies.readChunk(other, {
            copyId: FILE_ID,
            seq: 0,
          }),
        ).toEqual(refusedFor("copy-gone"));
      });
    });

    it("refuses a session it does not know", async () => {
      expect(
        await api.conversationUploads.putChunk(
          { origin, token: "unknown" },
          chunkOf(FIRST, { seq: 0, start: 0 }),
        ),
      ).toEqual({ ok: false, failure: "unauthorized" });
    });

    it("answers nothing while the server is out of reach", async () => {
      await script({ answers: "unreachable" });

      expect(
        await api.conversationUploads.putChunk(
          session,
          chunkOf(FIRST, { seq: 0, start: 0 }),
        ),
      ).toEqual({ ok: false, failure: "unreachable" });
    });
  },
);
