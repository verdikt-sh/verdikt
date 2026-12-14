import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { describeBlobStore } from "~/blob-store/test-utils/blob-store-contract";

import { DiskBlobStoreAdapter } from "./disk-blob-store.adapter";
import { InMemoryBlobStoreAdapter } from "./in-memory-blob-store.adapter";

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describeBlobStore({
  name: "on disk",
  capacity: { total: expect.any(Number), free: expect.any(Number) },
  open: async () => {
    const directory = await mkdtemp(join(tmpdir(), "verdikt-blob-store-"));
    directories.push(directory);
    return {
      store: new DiskBlobStoreAdapter({ root: join(directory, "blobs") }),
      unwritable: async () => {
        const file = join(directory, "a-file");
        await writeFile(file, "");
        return new DiskBlobStoreAdapter({ root: join(file, "blobs") });
      },
    };
  },
});

describeBlobStore({
  name: "in memory",
  capacity: null,
  open: () =>
    Promise.resolve({
      store: new InMemoryBlobStoreAdapter(),
      unwritable: () => {
        const store = new InMemoryBlobStoreAdapter();
        store.refuseWrites();
        return Promise.resolve(store);
      },
    }),
});

describe("DiskBlobStoreAdapter", () => {
  it("refuses to list a folder that does not exist, rather than list nothing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "verdikt-blob-store-"));
    directories.push(directory);
    const store = new DiskBlobStoreAdapter({ root: join(directory, "typo") });

    await expect(store.list()[Symbol.asyncIterator]().next()).rejects.toThrow(
      /the blob store cannot read .*typo/,
    );
  });
});
