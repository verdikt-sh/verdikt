import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { removalStopped } from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.constants";
import type {
  AccountFolderOptions,
  AccountFolderPort,
  FolderEntry,
  WrittenText,
} from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";

const REMOVING_PREFIX = ".removing-";
const WRITING_PREFIX = ".writing-";

const MISSING_CODES: ReadonlySet<unknown> = new Set(["ENOENT", "ENOTDIR"]);

const OPEN_FOLDER_NO_LINK =
  constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

function sameEntry(found: Stats, expected: Stats): boolean {
  return found.dev === expected.dev && found.ino === expected.ino;
}

function codeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? error.code
    : null;
}

export class NodeAccountFolderAdapter implements AccountFolderPort {
  public constructor(private readonly options: AccountFolderOptions) {}

  public root(): string {
    return this.options.root;
  }

  public async entryAt(path: string): Promise<FolderEntry> {
    let found: Stats;
    try {
      found = await lstat(path);
    } catch (error) {
      if (MISSING_CODES.has(codeOf(error))) {
        return "missing";
      }
      throw error;
    }
    if (found.isSymbolicLink()) {
      return "link";
    }
    return found.isDirectory() ? "folder" : "file";
  }

  public async foldersIn(path: string): Promise<string[]> {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name)
        .toSorted();
    } catch (error) {
      if (MISSING_CODES.has(codeOf(error))) {
        return [];
      }
      throw error;
    }
  }

  public async readText(path: string): Promise<string | null> {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (MISSING_CODES.has(codeOf(error))) {
        return null;
      }
      throw error;
    }
  }

  public async realPath(path: string): Promise<string | null> {
    return realpath(path).catch(() => null);
  }

  public async makeFolder(path: string, mode: number): Promise<void> {
    await mkdir(path, { recursive: true, mode });
  }

  public async writeNewFile({ path, text, mode }: WrittenText): Promise<void> {
    await writeFile(path, text, { flag: "wx", mode });
  }

  public async replaceFile({ path, text, mode }: WrittenText): Promise<void> {
    const beside = join(dirname(path), `${WRITING_PREFIX}${randomUUID()}`);
    try {
      await writeFile(beside, text, { flag: "wx", mode });
      await rename(beside, path);
    } finally {
      await rm(beside, { force: true });
    }
  }

  public async link(target: string, path: string): Promise<void> {
    await symlink(target, path);
  }

  public async removeFolder(folder: string): Promise<void> {
    const expected = await this.openedFolder(folder);
    if (expected === null) {
      return;
    }
    const away = join(dirname(folder), `${REMOVING_PREFIX}${randomUUID()}`);
    await rename(folder, away);
    await this.removeTree(away, expected);
  }

  public async removeLeftovers(): Promise<void> {
    const root = this.root();
    const names = await readdir(root).catch(() => []);
    for (const name of names) {
      const folder = join(root, name);
      const expected = name.startsWith(REMOVING_PREFIX)
        ? await this.openedFolder(folder)
        : null;
      if (expected !== null) {
        await this.removeTree(folder, expected);
      }
    }
  }

  private async openedFolder(folder: string): Promise<Stats | null> {
    let handle: FileHandle;
    try {
      handle = await open(folder, OPEN_FOLDER_NO_LINK);
    } catch (error) {
      if (codeOf(error) === "ENOENT") {
        return null;
      }
      throw removalStopped(folder, error);
    }
    try {
      return await handle.stat();
    } finally {
      await handle.close();
    }
  }

  private async removeTree(folder: string, expected: Stats): Promise<void> {
    const names = await this.namesIn(folder, expected);
    for (const name of names) {
      const entry = join(folder, name);
      const found = await lstat(entry);
      if (found.isDirectory()) {
        await this.removeTree(entry, found);
      } else {
        await unlink(entry);
      }
    }
    await rmdir(folder);
  }

  private async namesIn(folder: string, expected: Stats): Promise<string[]> {
    const handle = await open(folder, OPEN_FOLDER_NO_LINK).catch(
      (error: unknown) => {
        throw removalStopped(folder, error);
      },
    );
    try {
      if (!sameEntry(await handle.stat(), expected)) {
        throw removalStopped(folder);
      }
      const names = await readdir(folder);
      if (!sameEntry(await lstat(folder), expected)) {
        throw removalStopped(folder);
      }
      return names;
    } finally {
      await handle.close();
    }
  }
}
