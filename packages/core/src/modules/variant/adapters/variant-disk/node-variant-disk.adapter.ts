import {
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import type {
  VariantCopyInput,
  VariantDiskPort,
  VariantFileStat,
  VariantWriteInput,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";

const IGNORE_EVERYTHING = "*\n";

async function settled(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch {
    return false;
  }
}

export class NodeVariantDiskAdapter implements VariantDiskPort {
  public async exists(path: string): Promise<boolean> {
    return settled(() => stat(path));
  }

  public createFolder(path: string): Promise<boolean> {
    return settled(() => mkdir(path, { recursive: true }));
  }

  public async replace({ from, to }: VariantCopyInput): Promise<boolean> {
    const removed = await this.remove(to);
    if (!removed || !(await this.exists(from))) {
      return removed;
    }
    return settled(async () => {
      await mkdir(dirname(to), { recursive: true });
      await cp(from, to, { recursive: true, force: true });
    });
  }

  public copyFile({ from, to }: VariantCopyInput): Promise<boolean> {
    return settled(async () => {
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
    });
  }

  public write({ path, bytes }: VariantWriteInput): Promise<boolean> {
    return settled(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    });
  }

  public async files(folder: string): Promise<string[]> {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .toSorted();
    } catch {
      return [];
    }
  }

  public async bytesOf(path: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(path));
    } catch {
      return null;
    }
  }

  public async statOf(path: string): Promise<VariantFileStat | null> {
    try {
      const found = await stat(path);
      return found.isFile()
        ? { bytes: found.size, at: found.mtime.toISOString() }
        : null;
    } catch {
      return null;
    }
  }

  public async sameFile({ from, to }: VariantCopyInput): Promise<boolean> {
    try {
      const [left, right] = await Promise.all([readFile(from), readFile(to)]);
      return left.equals(right);
    } catch {
      return false;
    }
  }

  public remove(path: string): Promise<boolean> {
    return settled(() => rm(path, { recursive: true, force: true }));
  }

  public ignoreAll(folder: string): Promise<boolean> {
    return settled(async () => {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, ".gitignore"), IGNORE_EVERYTHING);
    });
  }
}
