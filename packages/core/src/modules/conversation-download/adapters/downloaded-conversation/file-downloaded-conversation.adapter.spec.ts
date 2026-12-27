import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { FileDownloadedConversationAdapter } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/file-downloaded-conversation.adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OF = { sessionId: "session-1", copyId: "copy-1" };
const HASH = createHash("sha256").update("hello").digest("hex");
const CHUNK = { seq: 0, hash: HASH, gzip: new Uint8Array(gzipSync("hello")) };
const WHOLE = { chunks: 1, bytes: 5 };

describe("FileDownloadedConversationAdapter", () => {
  let root: string;
  let adapter: FileDownloadedConversationAdapter;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-downloads-"));
    adapter = new FileDownloadedConversationAdapter({ root });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("checks every chunk again before it uses them, and drops one damaged on the disk", async () => {
    await adapter.addChunk(OF, CHUNK);
    await writeFile(
      join(root, OF.sessionId, "copy-1.chunks", `0_${HASH}`),
      gzipSync("HELLO"),
    );

    await expect(adapter.assemble(OF, WHOLE)).resolves.toBe("chunk-missing");

    await expect(adapter.find(OF.sessionId)).resolves.toBeNull();
    await expect(adapter.heldChunks(OF)).resolves.toEqual(new Set());
  });

  it("leaves only the conversation, readable by the user alone", async () => {
    await adapter.addChunk(OF, CHUNK);
    await adapter.assemble(OF, WHOLE);

    await expect(readdir(join(root, OF.sessionId))).resolves.toEqual([
      "copy-1.jsonl",
    ]);
    const { mode } = await stat(join(root, OF.sessionId, "copy-1.jsonl"));
    expect(mode & 0o777).toBe(0o600);
  });

  it("ignores a file a stop left half written", async () => {
    await adapter.addChunk(OF, CHUNK);
    await writeFile(join(root, OF.sessionId, "half.tmp"), "hel");

    await expect(adapter.find(OF.sessionId)).resolves.toBeNull();
    await adapter.assemble(OF, WHOLE);

    await expect(readdir(join(root, OF.sessionId))).resolves.toEqual([
      "copy-1.jsonl",
    ]);
  });
});
