import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import { describe, expect, it } from "vitest";

const LIMIT = { largestBytes: 1024 };

describe("ConversationChunkDomainService", () => {
  const chunks = new ConversationChunkDomainService();
  const raw = new TextEncoder().encode('{"type":"user"}\n');

  it("packs a chunk as the gzip of its bytes and the sha256 of the raw bytes", async () => {
    const packed = await chunks.pack(raw);

    expect(new Uint8Array(gunzipSync(packed.gzip))).toEqual(raw);
    expect(packed.hash).toBe(createHash("sha256").update(raw).digest("hex"));
  });

  it("opens again what it packed, and nothing that is not what its hash says", async () => {
    const packed = await chunks.pack(raw);

    await expect(chunks.unpack(packed, LIMIT)).resolves.toEqual(
      Buffer.from(raw),
    );
    await expect(
      chunks.unpack(
        { ...packed, hash: chunks.hashOf(new Uint8Array([1])) },
        LIMIT,
      ),
    ).resolves.toBeNull();
    await expect(
      chunks.unpack({ ...packed, gzip: new Uint8Array([1, 2, 3]) }, LIMIT),
    ).resolves.toBeNull();
    await expect(
      chunks.unpack(packed, { largestBytes: raw.length - 1 }),
    ).resolves.toBeNull();
  });
});
