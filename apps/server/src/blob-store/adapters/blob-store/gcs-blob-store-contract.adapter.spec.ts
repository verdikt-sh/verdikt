import { randomUUID } from "node:crypto";

import { GoogleAuth } from "google-auth-library";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { describeBlobStore } from "~/blob-store/test-utils/blob-store-contract";
import {
  type FakeGcs,
  startFakeGcs,
} from "~/blob-store/test-utils/fake-gcs.container";

import { GcsBlobStoreAdapter } from "./gcs-blob-store.adapter";

let gcs: FakeGcs;

beforeAll(async () => {
  gcs = await startFakeGcs();
});

afterAll(async () => {
  await gcs?.stop();
});

function storeOver(bucket: string): GcsBlobStoreAdapter {
  return new GcsBlobStoreAdapter({
    bucket,
    endpoint: gcs.endpoint(),
    accessToken: () => Promise.resolve("a-token"),
  });
}

async function newBucket(): Promise<string> {
  const bucket = `verdikt-${randomUUID()}`;
  await gcs.createBucket(bucket);
  return bucket;
}

describeBlobStore({
  name: "in a Google Cloud Storage bucket",
  capacity: null,
  open: async () => ({
    store: storeOver(await newBucket()),
    unwritable: () => Promise.resolve(storeOver(`never-made-${randomUUID()}`)),
  }),
});

describe("GcsBlobStoreAdapter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names each object by its blob key, slashes included", async () => {
    const bucket = await newBucket();
    const key = "conversations/an-org/a-copy/0_abcdef";

    await storeOver(bucket).put({
      key,
      bytes: new TextEncoder().encode("a chunk"),
    });

    await expect(gcs.objectsOf(bucket)).resolves.toEqual([key]);
  });

  it("lists every blob of a bucket that takes several pages to list", async () => {
    const bucket = await newBucket();
    const keys = ["org/aa/aa01", "org/bb/bb02", "org/cc/cc03"];
    for (const key of keys) {
      await storeOver(bucket).put({ key, bytes: new Uint8Array([1]) });
    }
    const listed: string[] = [];

    for await (const key of new GcsBlobStoreAdapter({
      bucket,
      endpoint: gcs.endpoint(),
      accessToken: () => Promise.resolve("a-token"),
      listPageSize: 2,
    }).list()) {
      listed.push(key);
    }

    expect(listed).toEqual(keys);
  });

  it("refuses to list a bucket that does not exist, rather than list nothing", async () => {
    const store = storeOver(`never-made-${randomUUID()}`);

    await expect(store.list()[Symbol.asyncIterator]().next()).rejects.toThrow(
      /the blob store cannot read the bucket/,
    );
  });

  it("leaves nothing in the bucket once it has checked it can write there", async () => {
    const bucket = await newBucket();

    await storeOver(bucket).ensureWritable();

    await expect(gcs.objectsOf(bucket)).resolves.toEqual([]);
  });

  it("sends nothing when Google gives the server no access token", async () => {
    vi.spyOn(GoogleAuth.prototype, "getAccessToken").mockResolvedValue(null);
    const bucket = await newBucket();
    const store = new GcsBlobStoreAdapter({ bucket, endpoint: gcs.endpoint() });

    await expect(store.ensureWritable()).rejects.toThrow(/no access token/);
    await expect(gcs.objectsOf(bucket)).resolves.toEqual([]);
  });
});
