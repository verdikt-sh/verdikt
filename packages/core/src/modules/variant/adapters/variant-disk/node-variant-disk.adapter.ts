import { randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import type {
  VariantCloneInput,
  VariantCopyInput,
  VariantDiskPort,
  VariantFileStat,
  VariantWriteInput,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";

const IGNORE_EVERYTHING = "*\n";
const CLONE_TIMEOUT_MS = 120_000;
const CLONE_MAX_BYTES = 64 * 1024;
const CLONE_PATH = "/bin:/usr/bin";
const SQLITE_NEIGHBOURS = ["-wal", "-shm"] as const;

const CLONE_ON_MAC = ["-c", "-R"];
const CLONE_ON_LINUX = ["--reflink=auto", "-R"];

export function cloneCommand({
  from,
  to,
  platform,
}: VariantCloneInput): string[] {
  const flags: Record<HostPlatform, string[]> = {
    darwin: CLONE_ON_MAC,
    linux: CLONE_ON_LINUX,
  };
  return [...flags[platform], from, to];
}

async function settled(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch {
    return false;
  }
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function entriesOf(folder: string): Promise<Dirent[]> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (isNotThere(error)) {
      return [];
    }
    throw error;
  }
}

async function emptyFolder(folder: string): Promise<void> {
  const names = await readdir(folder);
  await Promise.all(
    names.map((name) =>
      rm(join(folder, name), { recursive: true, force: true }),
    ),
  );
}

export class NodeVariantDiskAdapter implements VariantDiskPort {
  public constructor(private readonly processes: Pick<ProcessService, "run">) {}

  public async exists(path: string): Promise<boolean> {
    return settled(() => lstat(path));
  }

  public createFolder(path: string): Promise<boolean> {
    return settled(() => mkdir(path, { recursive: true }));
  }

  public async replace({ from, to }: VariantCopyInput): Promise<boolean> {
    const keepsFolder = (await isFolder(from)) && (await isFolder(to));
    const cleared = keepsFolder
      ? await settled(() => emptyFolder(to))
      : await this.remove(to);
    if (!cleared || !(await this.exists(from))) {
      return cleared;
    }
    return settled(async () => {
      await mkdir(dirname(to), { recursive: true });
      await cp(from, to, {
        recursive: true,
        force: true,
        verbatimSymlinks: true,
      });
    });
  }

  public async copyFile({ from, to }: VariantCopyInput): Promise<boolean> {
    const folder = dirname(to);
    const part = join(folder, `.verdikt-part-${randomUUID()}`);
    const copied = await settled(async () => {
      await mkdir(folder, { recursive: true });
      await cp(from, part, { verbatimSymlinks: true });
      await rename(part, to);
    });
    if (!copied) {
      await this.remove(part);
    }
    return copied;
  }

  public async clone(input: VariantCloneInput): Promise<boolean> {
    const pieces = [
      input,
      ...SQLITE_NEIGHBOURS.map((end) => ({
        ...input,
        from: `${input.from}${end}`,
        to: `${input.to}${end}`,
      })),
    ];
    for (const piece of pieces) {
      if (!(await this.cloned(piece))) {
        return false;
      }
    }
    return true;
  }

  private async cloned(input: VariantCloneInput): Promise<boolean> {
    const removed = await this.remove(input.to);
    if (!removed || !(await this.exists(input.from))) {
      return removed;
    }
    const folder = dirname(input.to);
    if (!(await this.createFolder(folder))) {
      return false;
    }
    const ran = await this.processes
      .run({
        owner: { kind: "variant-clone", id: input.to },
        command: "cp",
        args: cloneCommand(input),
        cwd: folder,
        env: { PATH: CLONE_PATH },
        timeoutMs: CLONE_TIMEOUT_MS,
        maxBytes: CLONE_MAX_BYTES,
      })
      .catch(() => null);
    if (ran?.exit.code === 0) {
      return true;
    }
    await this.remove(input.to);
    return settled(() =>
      cp(input.from, input.to, { recursive: true, force: true }),
    );
  }

  public write({ path, bytes }: VariantWriteInput): Promise<boolean> {
    return settled(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    });
  }

  public async files(
    folder: string,
    except: readonly string[] = [],
  ): Promise<string[]> {
    const listed = await entriesOf(folder);
    const inside = await Promise.all(
      listed.map(async (entry) => {
        if (!entry.isDirectory()) {
          return entry.isFile() || entry.isSymbolicLink() ? [entry.name] : [];
        }
        return except.includes(entry.name)
          ? []
          : (await this.files(join(folder, entry.name))).map(
              (path) => `${entry.name}/${path}`,
            );
      }),
    );
    return inside.flat().toSorted();
  }

  public async folders(folder: string): Promise<string[]> {
    return (await entriesOf(folder))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted();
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
      const links = await Promise.all([lstat(from), lstat(to)]);
      if (links.some((entry) => entry.isSymbolicLink())) {
        return (
          links.every((entry) => entry.isSymbolicLink()) &&
          (await readlink(from)) === (await readlink(to))
        );
      }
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
