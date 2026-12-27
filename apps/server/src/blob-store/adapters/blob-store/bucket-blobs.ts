import { randomUUID } from "node:crypto";

import type { BlobStorePort } from "./blob-store.port";

const PROBE_PREFIX = ".probe-";

const DELETES_AT_ONCE = 10;

export async function checkWritable(
  store: Pick<BlobStorePort, "put" | "delete">,
): Promise<void> {
  const probe = `${PROBE_PREFIX}${randomUUID()}`;
  await store.put({ key: probe, bytes: new Uint8Array() });
  await store.delete(probe);
}

export async function* blobKeysIn(
  pages: AsyncIterable<string[]>,
): AsyncIterable<string> {
  for await (const keys of pages) {
    yield* keys.filter((key) => !key.startsWith(PROBE_PREFIX));
  }
}

export async function deleteEach(
  pages: AsyncIterable<string[]>,
  store: Pick<BlobStorePort, "delete">,
): Promise<void> {
  for await (const keys of pages) {
    for (let start = 0; start < keys.length; start += DELETES_AT_ONCE) {
      const some = keys.slice(start, start + DELETES_AT_ONCE);
      await Promise.all(some.map((key) => store.delete(key)));
    }
  }
}
