import { beforeEach, describe, expect, it } from "vitest";

import type {
  BlobStoreCapacity,
  BlobStorePort,
} from "~/blob-store/adapters/blob-store/blob-store.port";

const KEY = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

const BYTES = new TextEncoder().encode("# Plan\n");

async function keysOf(store: BlobStorePort): Promise<string[]> {
  const keys: string[] = [];
  for await (const key of store.list()) {
    keys.push(key);
  }
  return keys;
}

interface StoreUnderTest {
  store: BlobStorePort;
  unwritable: () => Promise<BlobStorePort>;
}

export interface BlobStoreUnderTest {
  name: string;
  open: () => Promise<StoreUnderTest>;
  capacity: BlobStoreCapacity | null;
}

export function describeBlobStore({
  name,
  open,
  capacity: limits,
}: BlobStoreUnderTest): void {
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

    it("forgets a key it deletes, and only that one", async () => {
      const { store } = underTest;
      await store.put({ key: KEY, bytes: BYTES });
      await store.put({ key: `${KEY}0`, bytes: BYTES });

      await store.delete(KEY);

      await expect(store.has(KEY)).resolves.toBe(false);
      await expect(store.get(KEY)).resolves.toBeNull();
      await expect(store.has(`${KEY}0`)).resolves.toBe(true);
    });

    it("forgets everything under a prefix, and nothing beside it", async () => {
      const { store } = underTest;
      await store.put({ key: "copies/a/0", bytes: BYTES });
      await store.put({ key: "copies/a/b/1", bytes: BYTES });
      await store.put({ key: "copies/ab/0", bytes: BYTES });

      await store.deletePrefix("copies/a");

      await expect(store.has("copies/a/0")).resolves.toBe(false);
      await expect(store.has("copies/a/b/1")).resolves.toBe(false);
      await expect(store.has("copies/ab/0")).resolves.toBe(true);
    });

    it("deletes a key or a prefix it never had without failing", async () => {
      const { store } = underTest;

      await expect(store.delete(KEY)).resolves.toBeUndefined();
      await expect(store.deletePrefix("copies/a")).resolves.toBeUndefined();
    });

    it("has a capacity, with no more free room than in total, or no limit at all", async () => {
      const { store } = underTest;
      await store.ensureWritable();

      const capacity = await store.capacity();

      expect(capacity).toEqual(limits);
      expect(capacity?.free ?? 0).toBeLessThanOrEqual(capacity?.total ?? 0);
    });

    it("lists the key of every blob it keeps, and nothing it left while checking it can write", async () => {
      const { store } = underTest;
      const chunk =
        "conversations/0195f0c4-5b7a-7000-8000-000000000001/a-copy/0_abcdef";

      await store.ensureWritable();
      await store.put({ key: KEY, bytes: BYTES });
      await store.put({ key: chunk, bytes: BYTES });

      await expect(keysOf(store)).resolves.toEqual(
        expect.arrayContaining([KEY, chunk]),
      );
      await expect(keysOf(store)).resolves.toHaveLength(2);
    });

    it("lists nothing while it keeps nothing", async () => {
      await underTest.store.ensureWritable();

      await expect(keysOf(underTest.store)).resolves.toEqual([]);
    });

    it("says it can write, and fails when it cannot", async () => {
      await expect(underTest.store.ensureWritable()).resolves.toBeUndefined();
      await expect(
        (await underTest.unwritable()).ensureWritable(),
      ).rejects.toThrow(/the blob store cannot/);
    });
  });
}
