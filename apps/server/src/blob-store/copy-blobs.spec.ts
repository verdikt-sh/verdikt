import { describe, expect, it } from "vitest";

import type { BlobInput } from "~/blob-store/adapters/blob-store/blob-store.port";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobCopy, type CopiedBlob } from "~/blob-store/copy-blobs";

const DOCUMENT = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

const CHUNK = "conversations/0195f0c4-5b7a-7000-8000-000000000001/a-copy/0_ab";

const OTHER_DOCUMENT = "0195f0c4-5b7a-7000-8000-000000000001/cd/cdef01";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function storeWith(
  blobs: Record<string, string>,
): Promise<InMemoryBlobStoreAdapter> {
  const store = new InMemoryBlobStoreAdapter();
  for (const [key, text] of Object.entries(blobs)) {
    await store.put({ key, bytes: bytesOf(text) });
  }
  return store;
}

class FailingPutStore extends InMemoryBlobStoreAdapter {
  public constructor(private readonly refused: string) {
    super();
  }

  public override put(blob: BlobInput): Promise<void> {
    return blob.key === this.refused
      ? Promise.reject(new Error("the bucket said 503"))
      : super.put(blob);
  }
}

class GarblingStore extends InMemoryBlobStoreAdapter {
  public override put({ key }: BlobInput): Promise<void> {
    return super.put({ key, bytes: bytesOf("garbled") });
  }
}

describe("BlobCopy", () => {
  it("copies every blob the blob store it copies into lacks, with the same bytes", async () => {
    const source = await storeWith({
      [DOCUMENT]: "# Plan",
      [CHUNK]: "a chunk",
    });
    const target = new InMemoryBlobStoreAdapter();

    const report = await new BlobCopy({ from: source, to: target }).run();

    expect(report).toEqual({ copied: 2, skipped: 0, failed: [] });
    await expect(target.get(DOCUMENT)).resolves.toEqual(bytesOf("# Plan"));
    await expect(target.get(CHUNK)).resolves.toEqual(bytesOf("a chunk"));
  });

  it("skips the blobs the blob store it copies into already keeps, so a second run copies only what was added since", async () => {
    const source = await storeWith({ [DOCUMENT]: "# Plan" });
    const target = new InMemoryBlobStoreAdapter();
    await new BlobCopy({ from: source, to: target }).run();
    await source.put({ key: CHUNK, bytes: bytesOf("a chunk") });

    const report = await new BlobCopy({ from: source, to: target }).run();

    expect(report).toEqual({ copied: 1, skipped: 1, failed: [] });
    await expect(target.get(CHUNK)).resolves.toEqual(bytesOf("a chunk"));
  });

  it("counts a blob it could not write as failed, with why, and goes on with the others", async () => {
    const source = await storeWith({
      [DOCUMENT]: "# Plan",
      [OTHER_DOCUMENT]: "# Notes",
    });
    const target = new FailingPutStore(DOCUMENT);

    const report = await new BlobCopy({ from: source, to: target }).run();

    expect(report).toEqual({
      copied: 1,
      skipped: 0,
      failed: [{ key: DOCUMENT, reason: "the bucket said 503" }],
    });
    await expect(target.has(OTHER_DOCUMENT)).resolves.toBe(true);
  });

  it("counts a blob as failed when the blob store it copies into gives back other bytes", async () => {
    const source = await storeWith({ [DOCUMENT]: "# Plan" });

    const report = await new BlobCopy({
      from: source,
      to: new GarblingStore(),
    }).run();

    expect(report).toEqual({
      copied: 0,
      skipped: 0,
      failed: [
        {
          key: DOCUMENT,
          reason:
            "the blob store it copies into gives back bytes whose hash differs",
        },
      ],
    });
  });

  it("leaves the blob store it copies from as it was", async () => {
    const source = await storeWith({ [DOCUMENT]: "# Plan" });

    await new BlobCopy({
      from: source,
      to: new InMemoryBlobStoreAdapter(),
    }).run();

    expect(source.keys()).toEqual([DOCUMENT]);
    await expect(source.get(DOCUMENT)).resolves.toEqual(bytesOf("# Plan"));
  });

  it("tells each blob's outcome as it goes", async () => {
    const source = await storeWith({
      [DOCUMENT]: "# Plan",
      [CHUNK]: "a chunk",
    });
    const target = await storeWith({ [CHUNK]: "a chunk" });
    const told: CopiedBlob[] = [];

    await new BlobCopy({ from: source, to: target }).run((blob) =>
      told.push(blob),
    );

    expect(told).toEqual([
      { key: DOCUMENT, outcome: "copied" },
      { key: CHUNK, outcome: "skipped" },
    ]);
  });
});
