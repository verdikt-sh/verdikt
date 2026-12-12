import { randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import type { BlobInput, BlobStorePort } from "./blob-store.port";

const SAFE_KEY = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u;

const PRIVATE_DIRECTORY = 0o700;

const PRIVATE_FILE = 0o600;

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

  private pathOf(key: string): string {
    if (!SAFE_KEY.test(key)) {
      throw new Error("a blob key is made of plain segments only");
    }
    return join(this.options.root, key);
  }
}
