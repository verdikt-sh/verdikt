import { describe, expect, it } from "vitest";

import type { BlobStorePort } from "~/blob-store/adapters/blob-store/blob-store.port";
import { DiskBlobStoreAdapter } from "~/blob-store/adapters/blob-store/disk-blob-store.adapter";
import { GcsBlobStoreAdapter } from "~/blob-store/adapters/blob-store/gcs-blob-store.adapter";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreAddresses, CopyBlobsCli } from "~/blob-store/copy-blobs-cli";

const DOCUMENT = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

const CHUNK = "conversations/0195f0c4-5b7a-7000-8000-000000000001/a-copy/0_ab";

interface Run {
  code: number;
  out: string;
  err: string;
  opened: string[];
}

async function run(
  args: string[],
  stores: Record<string, BlobStorePort>,
): Promise<Run> {
  const result: Run = { code: 0, out: "", err: "", opened: [] };
  result.code = await new CopyBlobsCli({
    open: (address) => {
      result.opened.push(address);
      const store = stores[address];
      return store === undefined
        ? Promise.reject(new Error(`no store at ${address}`))
        : Promise.resolve(store);
    },
    out: (text) => {
      result.out += text;
    },
    err: (text) => {
      result.err += text;
    },
  }).run(args);
  return result;
}

async function storeWith(...keys: string[]): Promise<InMemoryBlobStoreAdapter> {
  const store = new InMemoryBlobStoreAdapter();
  for (const key of keys) {
    await store.put({ key, bytes: new TextEncoder().encode(key) });
  }
  return store;
}

describe("copy-blobs", () => {
  it("copies from the --from store to the --to store and ends with the counts", async () => {
    const source = await storeWith(DOCUMENT, CHUNK);
    const target = await storeWith(CHUNK);

    const result = await run(
      ["--from", "disk:/var/lib/verdikt/blobs", "--to", "gcs:a-bucket"],
      { "disk:/var/lib/verdikt/blobs": source, "gcs:a-bucket": target },
    );

    expect(result.code).toBe(0);
    expect(result.out).toBe("2 blobs: 1 copied, 1 skipped, 0 failed.\n");
    expect(target.keys()).toEqual(expect.arrayContaining([DOCUMENT, CHUNK]));
  });

  it("names each blob that failed with why, and ends with code 1", async () => {
    const source = await storeWith(DOCUMENT);
    const target = new InMemoryBlobStoreAdapter();
    target.put = () => Promise.reject(new Error("503 Backend Error"));

    const result = await run(["--from", "disk:/a", "--to", "gcs:b"], {
      "disk:/a": source,
      "gcs:b": target,
    });

    expect(result.code).toBe(1);
    expect(result.err).toContain(`${DOCUMENT}: 503 Backend Error`);
    expect(result.out).toBe("1 blob: 0 copied, 0 skipped, 1 failed.\n");
  });

  it("stops before copying when the --to store cannot be written", async () => {
    const source = await storeWith(DOCUMENT);
    const target = new InMemoryBlobStoreAdapter();
    target.refuseWrites();

    const result = await run(["--from", "disk:/a", "--to", "gcs:b"], {
      "disk:/a": source,
      "gcs:b": target,
    });

    expect(result).toMatchObject({ code: 1, out: "" });
    expect(result.err).toContain("the blob store cannot be written");
  });

  it("says how far it got as it goes", async () => {
    const keys = Array.from(
      { length: 250 },
      (_, index) => `org/aa/${String(index)}`,
    );
    const source = await storeWith(...keys);

    const result = await run(["--from", "disk:/a", "--to", "gcs:b"], {
      "disk:/a": source,
      "gcs:b": new InMemoryBlobStoreAdapter(),
    });

    expect(result.err).toBe("100 blobs looked at…\n200 blobs looked at…\n");
  });

  it.each([
    [[]],
    [["--from", "disk:/a"]],
    [["--from", "disk:/a", "--to"]],
    [["--to", "gcs:b", "--from", "disk:/a", "--extra"]],
    [["--from", "disk:/a", "--to", "disk:/a"]],
  ])(
    "shows its usage, opens nothing and ends with code 1 for %j",
    async (args) => {
      const result = await run(args, {});

      expect(result).toMatchObject({ code: 1, out: "", opened: [] });
      expect(result.err).toContain(
        "copy-blobs --from <disk:folder | gcs:bucket> --to <disk:folder | gcs:bucket>",
      );
    },
  );

  it("takes its two stores in either order", async () => {
    const source = await storeWith(DOCUMENT);
    const target = new InMemoryBlobStoreAdapter();

    const result = await run(["--to", "gcs:b", "--from", "disk:/a"], {
      "disk:/a": source,
      "gcs:b": target,
    });

    expect(result.code).toBe(0);
    expect(target.keys()).toEqual([DOCUMENT]);
  });

  it("says which store it could not open, and ends with code 1", async () => {
    const result = await run(["--from", "disk:/a", "--to", "gcs:b"], {
      "disk:/a": new InMemoryBlobStoreAdapter(),
    });

    expect(result).toMatchObject({ code: 1, out: "" });
    expect(result.err).toContain("no store at gcs:b");
  });
});

describe("BlobStoreAddresses", () => {
  it("opens a folder for disk: and a bucket for gcs:", async () => {
    await expect(
      new BlobStoreAddresses().open("disk:/var/lib/verdikt/blobs"),
    ).resolves.toBeInstanceOf(DiskBlobStoreAdapter);
    await expect(
      new BlobStoreAddresses().open("gcs:a-bucket"),
    ).resolves.toBeInstanceOf(GcsBlobStoreAdapter);
  });

  it.each(["s3:a-bucket", "disk:", "gcs:", "/var/lib/verdikt/blobs"])(
    "refuses %s, and says what it takes",
    async (address) => {
      await expect(new BlobStoreAddresses().open(address)).rejects.toThrow(
        "write disk:<folder> or gcs:<bucket>",
      );
    },
  );
});
