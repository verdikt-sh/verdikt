import { beforeEach, describe, expect, it } from "vitest";

import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";

const KEY = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

const BYTES = new TextEncoder().encode("# Plan\n");

export interface StoreUnderTest {
  store: BlobStorePort;
  unwritable: () => Promise<BlobStorePort>;
}

export function describeBlobStore(
  name: string,
  open: () => Promise<StoreUnderTest>,
): void {
  describe(`a blob store ${name}`, () => {
    let underTest: StoreUnderTest;

    beforeEach(async () => {
      underTest = await open();
    });

    it("gives back the bytes it was given, and keeps the first ones when the same key is put again", async () => {
      const { store } = underTest;

      await store.put({ key: KEY, bytes: BYTES });
      await store.put({ key: KEY, bytes: new TextEncoder().encode("other") });

      await expect(store.has(KEY)).resolves.toBe(true);
      await expect(store.get(KEY)).resolves.toEqual(BYTES);
    });

    it("gives back an empty blob", async () => {
      const { store } = underTest;

      await store.put({ key: KEY, bytes: new Uint8Array() });

      await expect(store.has(KEY)).resolves.toBe(true);
      await expect(store.get(KEY)).resolves.toEqual(new Uint8Array());
    });

    it("answers nothing for a key it was never given", async () => {
      const { store } = underTest;

      await expect(store.has(KEY)).resolves.toBe(false);
      await expect(store.get(KEY)).resolves.toBeNull();
    });

    it("says it can write, and fails when it cannot", async () => {
      await expect(underTest.store.ensureWritable()).resolves.toBeUndefined();
      await expect(
        (await underTest.unwritable()).ensureWritable(),
      ).rejects.toThrow(/the blob store cannot/);
    });
  });
}
