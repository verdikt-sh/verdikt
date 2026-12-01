import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, join, sep } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  LOCKED_COPIES_IGNORE,
  LOCKED_COPIES_ROOT,
  type LockedCopiesDiskPort,
  type LockedCopiesRemoveInput,
  type LockedCopiesWriteInput,
  type LockedCopiesWritten,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import type { LockedCopiesPathDomainService } from "@repo/core/modules/worktree/domain/services/locked-copies-path/locked-copies-path.domain-service";

const WRITING_SUFFIX = ".writing";

const DIRECTORY_MODE = 0o755;

const COPY_MODE = 0o444;

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

interface LockedCopiesCleaning {
  folder: string;
  relative: string;
  staying: ReadonlySet<string>;
}

interface LockedCopiesDirectories {
  base: string;
  segments: readonly string[];
  within: string | null;
}

export class NodeLockedCopiesDiskAdapter implements LockedCopiesDiskPort {
  public constructor(private readonly paths: LockedCopiesPathDomainService) {}

  public async write({
    worktreePath,
    content,
  }: LockedCopiesWriteInput): Promise<LockedCopiesWritten> {
    this.paths.refuseOutsideTheFolder({
      folder: content.folder,
      paths: [...content.files.map(({ path }) => path), ...content.kept],
    });
    const worktree = await realpath(worktreePath);
    const root = join(worktree, LOCKED_COPIES_ROOT);
    const folder = await this.directories({
      base: worktree,
      segments: [...LOCKED_COPIES_ROOT.split("/"), content.folder],
      within: null,
    });
    await writeFile(
      join(root, LOCKED_COPIES_IGNORE.name),
      LOCKED_COPIES_IGNORE.text,
      { flag: "wx" },
    ).catch((error: unknown) => {
      if (!hasCode(error, "EEXIST")) {
        throw error;
      }
    });
    for (const file of content.files) {
      const parent = await this.directories({
        base: folder,
        segments: file.path.split("/").slice(0, -1),
        within: folder,
      });
      await this.copy(join(parent, basename(file.path)), file.content);
    }
    const staying = new Set([
      ...content.files.map(({ path }) => path),
      ...content.kept,
    ]);
    const removed = await this.clean({ folder, relative: "", staying });
    return { written: content.files.length, removed };
  }

  public async remove({
    worktreePath,
    folder,
  }: LockedCopiesRemoveInput): Promise<void> {
    this.paths.refuseOutsideTheFolder({ folder, paths: [] });
    const target = join(
      await realpath(worktreePath),
      LOCKED_COPIES_ROOT,
      folder,
    );
    const real = await realpath(target).catch((error: unknown) => {
      if (hasCode(error, "ENOENT")) {
        return null;
      }
      throw error;
    });
    if (real === null) {
      return;
    }
    if (real !== target) {
      throw new ArgumentInvalidException(
        "a locked copies path leaves the locked copies",
      );
    }
    await rm(target, { recursive: true, force: true });
  }

  private async directories({
    base,
    segments,
    within,
  }: LockedCopiesDirectories): Promise<string> {
    let path = base;
    for (const segment of segments) {
      const next = join(path, segment);
      await mkdir(next, { mode: DIRECTORY_MODE }).catch((error: unknown) => {
        if (!hasCode(error, "EEXIST")) {
          throw error;
        }
      });
      const real = await realpath(next);
      const inside =
        within === null
          ? real === next
          : real === within || real.startsWith(`${within}${sep}`);
      if (!inside || !(await stat(real)).isDirectory()) {
        throw new ArgumentInvalidException(
          "a locked copies path leaves the locked copies",
        );
      }
      path = real;
    }
    return path;
  }

  private async copy(path: string, bytes: Uint8Array): Promise<void> {
    const writing = `${path}.${randomUUID()}${WRITING_SUFFIX}`;
    try {
      await writeFile(writing, bytes, { mode: COPY_MODE });
      await chmod(writing, COPY_MODE);
      await rename(writing, path);
    } finally {
      await rm(writing, { force: true });
    }
  }

  private async clean({
    folder,
    relative,
    staying,
  }: LockedCopiesCleaning): Promise<number> {
    const entries = await readdir(join(folder, relative), {
      withFileTypes: true,
    });
    let removed = 0;
    for (const entry of entries) {
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        removed += await this.clean({ folder, relative: path, staying });
        if ((await readdir(join(folder, path))).length === 0) {
          await rmdir(join(folder, path));
        }
      } else if (entry.name.endsWith(WRITING_SUFFIX)) {
        await rm(join(folder, path), { force: true });
      } else if (!staying.has(path)) {
        await rm(join(folder, path), { force: true });
        removed += 1;
      }
    }
    return removed;
  }
}
