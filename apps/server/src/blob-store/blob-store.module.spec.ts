import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CoreConfigModule } from "@repo/core/modules/config/config.module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BlobStoreModule } from "./blob-store.module";
import { BlobStoreService } from "./blob-store.service";

const KEY = "0195f0c4-5b7a-7000-8000-000000000001/ab/abcdef";

describe("BlobStoreModule", () => {
  let directory: string;
  let context: INestApplicationContext | null = null;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-blob-store-"));
  });

  afterEach(async () => {
    await context?.close();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it("keeps the blobs under VERDIKT_BLOB_DIR when no blob store is set", async () => {
    vi.stubEnv("VERDIKT_BLOB_DIR", directory);
    context = await NestFactory.createApplicationContext(
      {
        module: class Root {},
        imports: [
          CoreConfigModule.forRoot({ configOptions: { ignoreEnvFile: true } }),
          BlobStoreModule,
        ],
      },
      { logger: false },
    );
    const blobs = context.get(BlobStoreService);

    await blobs.ensureWritable();
    await blobs.put({ key: KEY, bytes: new TextEncoder().encode("# Plan\n") });

    await expect(readFile(join(directory, KEY), "utf8")).resolves.toBe(
      "# Plan\n",
    );
    await expect(blobs.has(KEY)).resolves.toBe(true);
    await expect(blobs.get(KEY)).resolves.toEqual(
      new TextEncoder().encode("# Plan\n"),
    );
  });
});
