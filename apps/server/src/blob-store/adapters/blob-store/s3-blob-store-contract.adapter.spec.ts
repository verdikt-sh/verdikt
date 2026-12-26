import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { describeBlobStore } from "~/blob-store/test-utils/blob-store-contract";
import {
  type LocalS3,
  startLocalS3,
} from "~/blob-store/test-utils/local-s3.container";

import {
  S3BlobStoreAdapter,
  type S3BlobStoreOptions,
} from "./s3-blob-store.adapter";

const KEY = "an-org/ab/abcdef";

const BYTES = new TextEncoder().encode("# Plan\n");

let s3: LocalS3;

beforeAll(async () => {
  s3 = await startLocalS3();
});

afterAll(async () => {
  await s3?.stop();
});

function storeOver(
  bucket: string,
  options: Partial<S3BlobStoreOptions> = {},
): S3BlobStoreAdapter {
  const settings = s3.settingsFor(bucket);
  return new S3BlobStoreAdapter({
    endpoint: s3.endpoint(),
    bucket,
    region: "auto",
    accessKeyId: settings.VERDIKT_S3_ACCESS_KEY_ID,
    secretAccessKey: settings.VERDIKT_S3_SECRET_ACCESS_KEY,
    ...options,
  });
}

async function newBucket(): Promise<string> {
  const bucket = `verdikt-${randomUUID()}`;
  await s3.createBucket(bucket);
  return bucket;
}

async function keysOf(store: S3BlobStoreAdapter): Promise<string[]> {
  const keys: string[] = [];
  for await (const key of store.list()) {
    keys.push(key);
  }
  return keys;
}

describeBlobStore({
  name: "in an S3-compatible bucket",
  capacity: null,
  open: async () => ({
    store: storeOver(await newBucket()),
    unwritable: () => Promise.resolve(storeOver(`never-made-${randomUUID()}`)),
  }),
});

describe("S3BlobStoreAdapter", () => {
  it("keeps each blob under its blob key, slashes included", async () => {
    const bucket = await newBucket();
    const key = "conversations/an-org/a-copy/0_abcdef";

    await storeOver(bucket).put({ key, bytes: BYTES });

    await expect(s3.objectsOf(bucket)).resolves.toEqual([key]);
    await expect(s3.read(bucket, key)).resolves.toEqual(BYTES);
  });

  it.each(["org/a b+c&d=e", "org/é(1)'!*~", "org/%2F%", 'org/<k>"?#'])(
    "signs, lists and deletes the odd key %j",
    async (key) => {
      const bucket = await newBucket();
      const store = storeOver(bucket);

      await store.put({ key, bytes: BYTES });

      await expect(store.has(key)).resolves.toBe(true);
      await expect(store.get(key)).resolves.toEqual(BYTES);
      await expect(keysOf(store)).resolves.toEqual([key]);
      await store.deletePrefix("org");
      await expect(s3.objectsOf(bucket)).resolves.toEqual([]);
    },
  );

  it("gives back a blob of 25 MiB, the default limit of a document", async () => {
    const store = storeOver(await newBucket());
    const bytes = new Uint8Array(randomBytes(25 * 1024 * 1024));

    await store.put({ key: KEY, bytes });

    const kept = await store.get(KEY);
    expect(Buffer.compare(kept ?? new Uint8Array(), bytes)).toBe(0);
  });

  it("lists and deletes every blob of a bucket that takes several pages to list", async () => {
    const bucket = await newBucket();
    const store = storeOver(bucket, { listPageSize: 2 });
    const keys = ["org/aa/aa01", "org/bb/bb02", "org/cc/cc03"];
    for (const key of keys) {
      await store.put({ key, bytes: BYTES });
    }

    await expect(keysOf(store)).resolves.toEqual(keys);
    await store.deletePrefix("org");

    await expect(s3.objectsOf(bucket)).resolves.toEqual([]);
  });

  it("never holds a blob as missing, nor a list as empty, when the bucket itself is missing", async () => {
    const store = storeOver(`never-made-${randomUUID()}`);

    await expect(store.get(KEY)).rejects.toThrow("404 NoSuchBucket");
    await expect(store.has(KEY)).rejects.toThrow("404 NoSuchBucket");
    await expect(store.delete(KEY)).rejects.toThrow("404 NoSuchBucket");
    await expect(store.deletePrefix("an-org")).rejects.toThrow(
      "404 NoSuchBucket",
    );
    await expect(keysOf(store)).rejects.toThrow("404 NoSuchBucket");
  });

  it.each([
    { name: "secret", options: { secretAccessKey: "another-secret" } },
    { name: "key", options: { accessKeyId: "another-key" } },
  ])("says which key to use when the $name is wrong", async ({ options }) => {
    const error: unknown = await storeOver(await newBucket(), options)
      .ensureWritable()
      .catch((thrown: unknown) => thrown);

    expect(String(error)).toMatch(
      /403 (SignatureDoesNotMatch|InvalidAccessKeyId)\. Use the access key ID/u,
    );
    expect(String(error)).not.toMatch(/another-|AWS4/u);
  });

  it("leaves nothing in the bucket once it has checked it can write there", async () => {
    const bucket = await newBucket();

    await storeOver(bucket).ensureWritable();

    await expect(s3.objectsOf(bucket)).resolves.toEqual([]);
  });
});
