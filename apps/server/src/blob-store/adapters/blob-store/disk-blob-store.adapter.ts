import { randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

import type {
  BlobInput,
  BlobStoreCapacity,
  BlobStorePort,
} from "./blob-store.port";

const SAFE_KEY = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u;

const PRIVATE_DIRECTORY = 0o700;

const PRIVATE_FILE = 0o600;

const DELETE_RETRIES = 5;

const DELETE_RETRY_DELAY_MS = 10;

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

export interface DiskBlobStoreOptions {
  root: string;
}

export class DiskBlobStoreAdapter implements BlobStorePort {
  public constructor(private readonly options: DiskBlobStoreOptions) {}

  public async put({ key, bytes }: BlobInput): Promise<void> {
    const path = this.pathOf(key);
    if (await this.has(key)) {
      return;
    }
    await mkdir(dirname(path), { recursive: true, mode: PRIVATE_DIRECTORY });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { mode: PRIVATE_FILE, flag: "wx" });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  public async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.pathOf(key)));
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  public async has(key: string): Promise<boolean> {
    try {
      await access(this.pathOf(key));
      return true;
    } catch (error) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  }

  public async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  public async deletePrefix(prefix: string): Promise<void> {
    await rm(this.pathOf(prefix), {
      recursive: true,
      force: true,
      maxRetries: DELETE_RETRIES,
      retryDelay: DELETE_RETRY_DELAY_MS,
    });
  }

  public async ensureWritable(): Promise<void> {
    const { root } = this.options;
    try {
      await mkdir(root, { recursive: true, mode: PRIVATE_DIRECTORY });
      const probe = join(root, `.probe-${randomUUID()}`);
      await writeFile(probe, "", { mode: PRIVATE_FILE, flag: "wx" });
      await rm(probe, { force: true });
    } catch (error) {
      throw new Error(
        `the blob store cannot write to ${root}: set VERDIKT_BLOB_DIR to a folder the server can write to`,
        { cause: error },
      );
    }
  }

  public async capacity(): Promise<BlobStoreCapacity> {
    const { blocks, bavail, bsize } = await statfs(this.options.root);
    return { total: blocks * bsize, free: bavail * bsize };
  }

  public async *list(): AsyncIterable<string> {
    const { root } = this.options;
    let entries;
    try {
      entries = await readdir(root, { recursive: true, withFileTypes: true });
    } catch (error) {
      throw new Error(`the blob store cannot read ${root}`, { cause: error });
    }
    for (const entry of entries) {
      const key = relative(root, join(entry.parentPath, entry.name))
        .split(sep)
        .join("/");
      if (entry.isFile() && SAFE_KEY.test(key)) {
        yield key;
      }
    }
  }

  private pathOf(key: string): string {
    if (!SAFE_KEY.test(key)) {
      throw new Error("a blob key is made of plain segments only");
    }
    return join(this.options.root, key);
  }
}
