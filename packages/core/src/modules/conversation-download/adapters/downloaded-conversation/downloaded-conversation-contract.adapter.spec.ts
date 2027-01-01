import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";

import type { DownloadLimits } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.constants";
import type { DownloadedConversationPort } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import { FileDownloadedConversationAdapter } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/file-downloaded-conversation.adapter";
import { InMemoryDownloadedConversationAdapter } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/in-memory-downloaded-conversation.adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-26T08:00:00.000Z");
const LIMITS: DownloadLimits = { storeBytes: 25, unusedMs: 30 * DAY_MS };
const OF = { sessionId: "session-1", copyId: "copy-1" };
const NONE: ReadonlySet<string> = new Set();

interface Bed {
  port: DownloadedConversationPort;
  read: (sessionId: string) => Promise<string | null>;
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

function chunkOf(seq: number, text: string) {
  return {
    seq,
    hash: createHash("sha256").update(text).digest("hex"),
    gzip: new Uint8Array(gzipSync(text)),
  };
}

const ADAPTERS: [string, (root: string) => Bed][] = [
  [
    "file",
    (root) => {
      const port = new FileDownloadedConversationAdapter({
        root,
        limits: LIMITS,
      });
      return {
        port,
        read: async (sessionId) => {
          const found = await port.find(sessionId);
          return found === null ? null : readFile(found.file, "utf8");
        },
      };
    },
  ],
  [
    "in-memory",
    () => {
      const port = new InMemoryDownloadedConversationAdapter(LIMITS);
      return {
        port,
        read: (sessionId) => {
          const bytes = port.read(sessionId);
          return Promise.resolve(
            bytes === null ? null : Buffer.from(bytes).toString("utf8"),
          );
        },
      };
    },
  ],
];

describe.each(ADAPTERS)("DownloadedConversationPort (%s)", (_, bedOf) => {
  let folder: string;
  let port: DownloadedConversationPort;
  let read: Bed["read"];

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "verdikt-downloads-"));
    ({ port, read } = bedOf(join(folder, "downloads")));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  async function downloaded(
    sessionId: string,
    { text, usedAt }: { text: string; usedAt: Date },
  ) {
    const of = { sessionId, copyId: "copy-1" };
    await port.addChunk(of, chunkOf(0, text));
    await port.assemble(of, { chunks: 1, bytes: text.length });
    await port.used(sessionId, usedAt);
  }

  it("puts the chunks end to end, whatever the order they came in", async () => {
    await expect(port.find(OF.sessionId)).resolves.toBeNull();
    await expect(port.addChunk(OF, chunkOf(1, "world"))).resolves.toBe(true);
    await expect(port.addChunk(OF, chunkOf(0, "hello "))).resolves.toBe(true);
    await expect(port.heldChunks(OF)).resolves.toEqual(new Set([0, 1]));
    await expect(port.find(OF.sessionId)).resolves.toBeNull();

    await expect(port.assemble(OF, { chunks: 2, bytes: 11 })).resolves.toBe(
      "assembled",
    );

    await expect(read(OF.sessionId)).resolves.toBe("hello world");
    await expect(port.find(OF.sessionId)).resolves.toMatchObject({
      copyId: "copy-1",
      bytes: 11,
    });
    await expect(port.heldChunks(OF)).resolves.toEqual(new Set());
  });

  it("sizes each conversation it holds", async () => {
    await expect(port.sizes()).resolves.toEqual(new Map());
    await port.addChunk(OF, chunkOf(0, "hello"));
    await port.assemble(OF, { chunks: 1, bytes: 5 });

    const sizes = await port.sizes();

    expect([...sizes.keys()]).toEqual([OF.sessionId]);
    expect(sizes.get(OF.sessionId)).toBeGreaterThanOrEqual(5);
  });

  it("refuses a chunk that is not what its hash says, or not gzip", async () => {
    const chunk = chunkOf(0, "hello");

    await expect(
      port.addChunk(OF, { ...chunk, hash: chunkOf(0, "other").hash }),
    ).resolves.toBe(false);
    await expect(
      port.addChunk(OF, { ...chunk, gzip: new Uint8Array([1, 2, 3]) }),
    ).resolves.toBe(false);

    await expect(port.heldChunks(OF)).resolves.toEqual(new Set());
  });

  describe("a file beside the conversation", () => {
    const whole = "hello world";
    const side = (...chunks: ReturnType<typeof chunkOf>[]) => ({
      hash: chunkOf(0, whole).hash,
      bytes: whole.length,
      chunks: Readable.from(chunks),
    });

    it("is staged whole, and is the same when asked again", async () => {
      await downloaded(OF.sessionId, { text: "hello", usedAt: NOW });

      await expect(
        port.addBeside(OF, side(chunkOf(0, "hello "), chunkOf(1, "world"))),
      ).resolves.toEqual(expect.any(String));
      await expect(
        port.addBeside(OF, side(chunkOf(0, "hello "), chunkOf(1, "world"))),
      ).resolves.toEqual(expect.any(String));
    });

    it.each([
      {
        what: "a chunk is damaged",
        last: { ...chunkOf(1, "world"), hash: "" },
      },
      { what: "a chunk is another", last: chunkOf(1, "wurld") },
      { what: "a chunk is missing", last: null },
    ])("is refused when $what", async ({ last }) => {
      await downloaded(OF.sessionId, { text: "hello", usedAt: NOW });

      await expect(
        port.addBeside(
          OF,
          side(chunkOf(0, "hello "), ...(last === null ? [] : [last])),
        ),
      ).resolves.toBeNull();
    });
  });

  it("assembles nothing while a chunk is missing, and keeps the ones it has", async () => {
    await port.addChunk(OF, chunkOf(0, "hello"));

    await expect(port.assemble(OF, { chunks: 2, bytes: 10 })).resolves.toBe(
      "chunk-missing",
    );

    await expect(port.find(OF.sessionId)).resolves.toBeNull();
    await expect(port.heldChunks(OF)).resolves.toEqual(new Set([0]));
  });

  it("starts from nothing when the chunks do not add up to the size of the copy", async () => {
    await port.addChunk(OF, chunkOf(0, "hello"));

    await expect(port.assemble(OF, { chunks: 1, bytes: 6 })).resolves.toBe(
      "other-size",
    );

    await expect(port.find(OF.sessionId)).resolves.toBeNull();
    await expect(port.heldChunks(OF)).resolves.toEqual(new Set());
  });

  it("replaces the conversation of a session with a newer copy, and only once that one is whole", async () => {
    await downloaded(OF.sessionId, { text: "first", usedAt: NOW });
    const next = { ...OF, copyId: "copy-2" };
    await port.addChunk(next, chunkOf(0, "second"));

    await expect(read(OF.sessionId)).resolves.toBe("first");
    await port.assemble(next, { chunks: 1, bytes: 6 });

    await expect(read(OF.sessionId)).resolves.toBe("second");
    await expect(port.find(OF.sessionId)).resolves.toMatchObject({
      copyId: "copy-2",
    });
  });

  it("names the sessions it has a whole conversation of", async () => {
    await expect(port.among(["whole"])).resolves.toEqual(new Set());
    await downloaded("whole", { text: "a", usedAt: NOW });
    await downloaded("other", { text: "b", usedAt: NOW });
    await port.addChunk({ ...OF, sessionId: "begun" }, chunkOf(0, "c"));

    await expect(port.among(["whole", "begun", "unknown"])).resolves.toEqual(
      new Set(["whole"]),
    );
  });

  it("removes the conversations used the longest ago once they pass the size allowed", async () => {
    await downloaded("old", { text: "0123456789", usedAt: daysAgo(3) });
    await downloaded("older", { text: "0123456789", usedAt: daysAgo(5) });
    await downloaded("recent", { text: "0123456789", usedAt: daysAgo(1) });

    await port.prune({ at: NOW, busy: NONE });

    await expect(read("older")).resolves.toBeNull();
    await expect(read("old")).resolves.toBe("0123456789");
    await expect(read("recent")).resolves.toBe("0123456789");
  });

  it("removes what was not used for thirty days, a started download included, but never a busy one", async () => {
    await downloaded("unused", { text: "a", usedAt: daysAgo(31) });
    await downloaded("busy", { text: "b", usedAt: daysAgo(31) });
    const started = { sessionId: "started", copyId: "copy-1" };
    await port.addChunk(started, chunkOf(0, "c"));
    await port.used("started", daysAgo(31));

    await port.prune({ at: NOW, busy: new Set(["busy"]) });

    await expect(read("unused")).resolves.toBeNull();
    await expect(read("busy")).resolves.toBe("b");
    await expect(port.heldChunks(started)).resolves.toEqual(new Set());
  });

  it("removes one conversation with the chunks of its next copy, and leaves the others", async () => {
    await downloaded(OF.sessionId, { text: "a", usedAt: NOW });
    await downloaded("other", { text: "b", usedAt: NOW });
    const next = { ...OF, copyId: "copy-2" };
    await port.addChunk(next, chunkOf(0, "c"));

    await port.remove(OF.sessionId);

    await expect(port.find(OF.sessionId)).resolves.toBeNull();
    await expect(port.heldChunks(next)).resolves.toEqual(new Set());
    await expect(read("other")).resolves.toBe("b");
  });

  it("has nothing to prune, mark as used, remove or discard before the first download", async () => {
    await expect(port.prune({ at: NOW, busy: NONE })).resolves.toBeUndefined();
    await expect(port.used("none", NOW)).resolves.toBeUndefined();
    await expect(port.remove("none")).resolves.toBeUndefined();
    await expect(port.discardChunks(OF)).resolves.toBeUndefined();
  });
});
