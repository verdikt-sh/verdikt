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

class GarblingOnceStore extends InMemoryBlobStoreAdapter {
  #garbles = true;

  public override put({ key, bytes }: BlobInput): Promise<void> {
    const kept = this.#garbles ? bytesOf("garbled") : bytes;
    this.#garbles = false;
    return super.put({ key, bytes: kept });
  }
}

class UnreadableOnceStore extends InMemoryBlobStoreAdapter {
  #readable = false;

  public override get(key: string): Promise<Uint8Array | null> {
    if (this.#readable) {
      return super.get(key);
    }
    this.#readable = true;
    return Promise.reject(new Error("the bucket said 503"));
  }
}

class StuckGarblingStore extends GarblingStore {
  public override delete(): Promise<void> {
    return Promise.reject(new Error("the bucket said 403"));
  }
}

class ForgettingStore extends InMemoryBlobStoreAdapter {
  public override get(): Promise<Uint8Array | null> {
    return Promise.resolve(null);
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

  it.each([
    ["read back with other bytes", () => new GarblingOnceStore()],
    ["could not be read back", () => new UnreadableOnceStore()],
  ])(
    "copies again, on the next run, a blob it %s, rather than skip it as kept",
    async (_name, open) => {
      const from = await storeWith({ [DOCUMENT]: "# Plan" });
      const to = open();
      const first = await new BlobCopy({ from, to }).run();
      expect(first).toMatchObject({ copied: 0, failed: [{ key: DOCUMENT }] });

      const second = await new BlobCopy({ from, to }).run();

      expect(second).toEqual({ copied: 1, skipped: 0, failed: [] });
      await expect(to.get(DOCUMENT)).resolves.toEqual(bytesOf("# Plan"));
    },
  );

  it("says so when it cannot remove the blob it could not check, which the next run would skip", async () => {
    const from = await storeWith({ [DOCUMENT]: "# Plan" });

    const { failed } = await new BlobCopy({
      from,
      to: new StuckGarblingStore(),
    }).run();

    expect(failed).toEqual([
      {
        key: DOCUMENT,
        reason:
          "the blob store it copies into gives back bytes whose hash differs; remove this blob from it before the next run, since it could not be removed: the bucket said 403",
      },
    ]);
  });

  it("goes on from where a copy cut half-way stopped, and ends with every blob", async () => {
    const from = await storeWith({
      [DOCUMENT]: "# Plan",
      [CHUNK]: "a chunk",
      [OTHER_DOCUMENT]: "# Notes",
    });
    const to = new InMemoryBlobStoreAdapter();
    await expect(
      new BlobCopy({ from, to }).run(({ key }) => {
        if (key === CHUNK) {
          throw new Error("cut");
        }
      }),
    ).rejects.toThrow("cut");
    expect(to.keys()).toEqual([DOCUMENT, CHUNK]);

    const report = await new BlobCopy({ from, to }).run();

    expect(report).toEqual({ copied: 1, skipped: 2, failed: [] });
    expect(to.keys()).toEqual(from.keys());
  });

  it("counts a blob as failed when either blob store no longer keeps it", async () => {
    const listed = new ForgettingStore();
    await listed.put({ key: DOCUMENT, bytes: bytesOf("# Plan") });
    const target = new InMemoryBlobStoreAdapter();

    const gone = await new BlobCopy({ from: listed, to: target }).run();
    const lost = await new BlobCopy({
      from: await storeWith({ [DOCUMENT]: "# Plan" }),
      to: new ForgettingStore(),
    }).run();

    expect(gone.failed).toEqual([
      {
        key: DOCUMENT,
        reason: "the blob store it copies from no longer keeps it",
      },
    ]);
    expect(target.keys()).toEqual([]);
    expect(lost.failed).toEqual([
      {
        key: DOCUMENT,
        reason: "the blob store it copies into lost it once written",
      },
    ]);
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
