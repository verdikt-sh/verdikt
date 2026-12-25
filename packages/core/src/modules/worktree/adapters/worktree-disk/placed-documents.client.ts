import { randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";

import {
  IGNORE_EVERYTHING,
  isStagedDocument,
  stagedDocumentName,
  TASKS_IGNORE,
  TASKS_PREFIX,
} from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import type {
  PutBackFailure,
  PutBackKeptDocuments,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";

const NO_LINK_CODES: ReadonlySet<unknown> = new Set([
  "EPERM",
  "ENOTSUP",
  "EOPNOTSUPP",
  "ENOSYS",
]);

export interface PlacedEntry {
  path: string;
  content: () => Promise<Uint8Array | string>;
}

export function codeOf(error: unknown): unknown {
  return error instanceof Error ? Reflect.get(error, "code") : null;
}

export function isInside(root: string, real: string): boolean {
  return real === root || real.startsWith(root + sep);
}

export async function entryAt(
  path: string,
): Promise<"file" | "folder" | "other" | null> {
  try {
    const stats = await lstat(path);
    if (stats.isDirectory()) {
      return "folder";
    }
    return stats.isFile() ? "file" : "other";
  } catch {
    return null;
  }
}

async function leadsNowhere(path: string): Promise<boolean> {
  return stat(path).then(
    () => false,
    (error: unknown) => codeOf(error) === "ENOENT",
  );
}

export class PlacedDocumentsClient {
  public async place(
    root: string,
    entries: readonly PlacedEntry[],
  ): Promise<PutBackKeptDocuments> {
    if (entries.some(({ path }) => path.startsWith(TASKS_PREFIX))) {
      await this.writeNew(root, {
        path: TASKS_IGNORE,
        content: () => Promise.resolve(IGNORE_EVERYTHING),
      });
    }
    const placed: PutBackKeptDocuments = {
      putBack: [],
      alreadyThere: [],
      failed: [],
    };
    for (const entry of entries) {
      const { path } = entry;
      const written = await this.writeNew(root, entry);
      if (written === "written") {
        placed.putBack.push(path);
      } else if (written === "there") {
        placed.alreadyThere.push(path);
      } else {
        placed.failed.push({ path, reason: written });
      }
    }
    return placed;
  }

  private async writeNew(
    root: string,
    { path, content }: PlacedEntry,
  ): Promise<"written" | "there" | PutBackFailure> {
    try {
      const parent = await this.parentInside(root, dirname(path));
      if (parent === null) {
        return "unwritable";
      }
      await this.clearStaged(parent);
      const file = join(parent, basename(path));
      if ((await entryAt(file)) !== null) {
        return (await leadsNowhere(file)) ? "unwritable" : "there";
      }
      const bytes = await content().catch(() => null);
      if (bytes === null) {
        return "unreadable";
      }
      if (!(await this.placeWhole(file, bytes))) {
        return "there";
      }
      const real = await realpath(file).catch(() => null);
      return real !== null && isInside(root, real) ? "written" : "unwritable";
    } catch {
      return "unwritable";
    }
  }

  private async clearStaged(folder: string): Promise<void> {
    const names = await readdir(folder).catch(() => []);
    for (const name of names.filter(isStagedDocument)) {
      const staged = join(folder, name);
      if ((await entryAt(staged)) === "file") {
        await rm(staged, { force: true }).catch(() => undefined);
      }
    }
  }

  private async placeWhole(
    file: string,
    bytes: Uint8Array | string,
  ): Promise<boolean> {
    const staged = join(dirname(file), stagedDocumentName(randomUUID()));
    try {
      await writeFile(staged, bytes, { flag: "wx" });
      await link(staged, file);
      return true;
    } catch (error) {
      const code = codeOf(error);
      if (code === "EEXIST") {
        return false;
      }
      if (NO_LINK_CODES.has(code)) {
        return await this.writeWhole(file, bytes);
      }
      throw error;
    } finally {
      await rm(staged, { force: true }).catch(() => undefined);
    }
  }

  private async writeWhole(
    file: string,
    bytes: Uint8Array | string,
  ): Promise<boolean> {
    const handle = await open(file, "wx").catch((error: unknown) => {
      if (codeOf(error) === "EEXIST") {
        return null;
      }
      throw error;
    });
    if (handle === null) {
      return false;
    }
    try {
      await handle.writeFile(bytes);
      return true;
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    } finally {
      await handle.close();
    }
  }

  private async parentInside(
    root: string,
    folder: string,
  ): Promise<string | null> {
    let at = root;
    for (const name of folder === "." ? [] : folder.split("/")) {
      const next = join(at, name);
      if ((await entryAt(next)) === null) {
        await mkdir(next).catch((error: unknown) => {
          if (codeOf(error) !== "EEXIST") {
            throw error;
          }
        });
      }
      const real = await realpath(next).catch(() => null);
      if (
        real === null ||
        !isInside(root, real) ||
        (await entryAt(real)) !== "folder"
      ) {
        return null;
      }
      at = real;
    }
    return at;
  }
}
