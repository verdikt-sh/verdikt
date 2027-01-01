import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
  access,
  chmod,
  constants,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { EventLoopPace } from "@repo/core/libs/async/event-loop-pace";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import {
  holdsProtected,
  isProtectedName,
} from "@repo/core/libs/fs/protected-names";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  type FileSetAside,
  type FindIgnoredInput,
  type IgnoredFile,
  type IgnoredFilesDiskPort,
  type IgnoredFilesFound,
  type LeftAsideInput,
  type WorktreePathInput,
  type WorktreePathsInput,
} from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";
import { z } from "zod";

const ASIDE_PREFIX = ".verdikt-aside-";
const REMOVED_PREFIX = ".verdikt-removed-";
const HELD = "held";
const ORIGIN = "origin.json";
const ORIGIN_JSON = versionedJson(
  z.object({ worktree: z.string(), path: z.string() }),
);
const PRIVATE_FOLDER = 0o700;
const LONGEST_TURN_MS = 8;

interface Weighed {
  bytes: number;
}

async function statsOf(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    if (isNotThere(error)) {
      return null;
    }
    throw error;
  }
}

function isSame(one: Stats, other: Stats): boolean {
  return one.dev === other.dev && one.ino === other.ino;
}

async function openUp(folder: string): Promise<void> {
  try {
    await access(folder, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch {
    await chmod(folder, PRIVATE_FOLDER);
  }
}

export class NodeIgnoredFilesDiskAdapter implements IgnoredFilesDiskPort {
  public constructor(private readonly logger: Pick<LoggerPort, "warn">) {}

  public async find({
    worktree,
    ignored,
    matches,
  }: FindIgnoredInput): Promise<IgnoredFilesFound> {
    const files: IgnoredFile[] = [];
    const held: string[] = [];
    const pace = new EventLoopPace(LONGEST_TURN_MS);
    const left = ignored
      .map((path) => path.replace(/\/$/u, ""))
      .filter((path) => !path.split("/").some(isProtectedName));
    for (let path = left.pop(); path !== undefined; path = left.pop()) {
      await pace.breathe();
      if (!matches(path)) {
        for (const inside of await this.inside(worktree, path)) {
          left.push(inside);
        }
        continue;
      }
      const weighed = await this.weighed(join(worktree, path));
      if (weighed === "held") {
        held.push(path);
      } else if (weighed !== "gone") {
        files.push({ path, bytes: weighed.bytes });
      }
    }
    return { files, held };
  }

  public async setAside({
    worktree,
    path,
  }: WorktreePathInput): Promise<FileSetAside | null> {
    const before = await this.reached({ worktree, path });
    if (before === null) {
      return null;
    }
    const folder = join(dirname(worktree), `${ASIDE_PREFIX}${randomUUID()}`);
    const file = { worktree, path, aside: join(folder, HELD) };
    await mkdir(folder, { mode: PRIVATE_FOLDER });
    try {
      await writeFile(
        join(folder, ORIGIN),
        ORIGIN_JSON.stringify({ worktree, path }),
      );
      await rename(join(worktree, path), file.aside);
    } catch (error) {
      await rm(folder, { recursive: true, force: true });
      if (isNotThere(error)) {
        return null;
      }
      throw error;
    }
    if (isSame(before, await lstat(file.aside))) {
      return file;
    }
    await this.putBack(file);
    return null;
  }

  public async putBack({ worktree, path, aside }: FileSetAside): Promise<void> {
    const from = join(worktree, path);
    if (
      !(await this.isReachable({ worktree, path })) ||
      (await statsOf(from)) !== null
    ) {
      this.logger.warn("a file set aside could not go back to its place", {
        path: aside,
      });
      return;
    }
    await rename(aside, from);
    await rm(dirname(aside), { recursive: true, force: true });
  }

  public async discard(file: FileSetAside): Promise<number | null> {
    const weighed = await this.weighed(file.aside);
    if (weighed === "held") {
      await this.putBack(file);
      return null;
    }
    if (weighed === "gone") {
      return null;
    }
    const folder = dirname(file.aside);
    const leaving = join(
      dirname(folder),
      `${REMOVED_PREFIX}${basename(folder).slice(ASIDE_PREFIX.length)}`,
    );
    await rename(folder, leaving);
    await this.deleted(leaving);
    return weighed.bytes;
  }

  public async clearLeftAside({
    folder,
    before,
  }: LeftAsideInput): Promise<void> {
    for (const name of (await this.namesIn(folder)) ?? []) {
      const isAside = name.startsWith(ASIDE_PREFIX);
      if (!isAside && !name.startsWith(REMOVED_PREFIX)) {
        continue;
      }
      const left = join(folder, name);
      const stats = await statsOf(left);
      if (stats?.isDirectory() !== true || stats.ctime >= before) {
        continue;
      }
      try {
        await (isAside ? this.restored(left) : this.deleted(left));
      } catch (error) {
        this.logger.warn("files set aside could not be cleared, they stay", {
          path: left,
          err: error,
        });
      }
    }
  }

  public async sizesOf({
    worktree,
    paths,
  }: WorktreePathsInput): Promise<IgnoredFile[]> {
    const sized = await inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path) => ({
        path,
        stats: await statsOf(join(worktree, path)),
      }),
    });
    return sized.flatMap(({ path, stats }) =>
      stats?.isFile() === true ? [{ path, bytes: stats.size }] : [],
    );
  }

  private async restored(folder: string): Promise<void> {
    const aside = join(folder, HELD);
    if ((await statsOf(aside)) === null) {
      await rm(folder, { recursive: true, force: true });
      return;
    }
    const origin = ORIGIN_JSON.parse(
      await readFile(join(folder, ORIGIN), "utf8"),
    );
    if (dirname(origin.worktree) !== dirname(folder)) {
      throw new Error("the files set aside come from another place");
    }
    await this.putBack({ ...origin, aside });
  }

  private async reached(input: WorktreePathInput): Promise<Stats | null> {
    if (!(await this.isReachable(input))) {
      return null;
    }
    const root = await statsOf(input.worktree);
    const target = await statsOf(join(input.worktree, input.path));
    return root !== null && target?.dev === root.dev ? target : null;
  }

  private async isReachable({
    worktree,
    path,
  }: WorktreePathInput): Promise<boolean> {
    const names = path.split("/");
    const isOutside = names.some(
      (name) =>
        name === "" || name === "." || name === ".." || isProtectedName(name),
    );
    const root = isOutside ? null : await statsOf(worktree);
    if (root?.isDirectory() !== true) {
      return false;
    }
    let at = worktree;
    for (const name of names.slice(0, -1)) {
      at = join(at, name);
      const folder = await statsOf(at);
      const inside = await this.namesIn(at);
      if (
        folder?.isDirectory() !== true ||
        folder.dev !== root.dev ||
        inside === null ||
        holdsProtected(inside)
      ) {
        return false;
      }
    }
    return true;
  }

  private async inside(worktree: string, path: string): Promise<string[]> {
    const at = join(worktree, path);
    if ((await statsOf(at))?.isDirectory() !== true) {
      return [];
    }
    const names = await this.namesIn(at);
    return names === null || holdsProtected(names)
      ? []
      : names.map((name) => `${path}/${name}`);
  }

  private async namesIn(folder: string): Promise<string[] | null> {
    try {
      return await readdir(folder);
    } catch (error) {
      if (isNotThere(error)) {
        return [];
      }
      this.logger.warn("a folder git ignores could not be read", {
        err: error,
      });
      return null;
    }
  }

  private async weighed(path: string): Promise<Weighed | "held" | "gone"> {
    const top = await statsOf(path);
    if (top === null) {
      return "gone";
    }
    if (!top.isDirectory()) {
      return { bytes: top.size };
    }
    const pace = new EventLoopPace(LONGEST_TURN_MS);
    const left = [path];
    let bytes = 0;
    for (let at = left.pop(); at !== undefined; at = left.pop()) {
      const folder = at;
      const names = await this.namesIn(folder);
      if (names === null || holdsProtected(names)) {
        return "held";
      }
      const entries = await inBatches(names, {
        size: FILE_READS_AT_ONCE,
        map: async (name) => ({
          name,
          stats: await statsOf(join(folder, name)),
        }),
      });
      for (const { name, stats } of entries) {
        if (stats !== null && stats.dev !== top.dev) {
          return "held";
        }
        if (stats?.isDirectory() === true) {
          left.push(join(folder, name));
        } else {
          bytes += stats?.size ?? 0;
        }
      }
      await pace.breathe();
    }
    return { bytes };
  }

  private async deleted(top: string): Promise<void> {
    const left = [top];
    for (let at = left.pop(); at !== undefined; at = left.pop()) {
      const folder = at;
      await openUp(folder);
      const entries = await readdir(folder, { withFileTypes: true });
      left.push(
        ...entries
          .filter((entry) => entry.isDirectory())
          .map(({ name }) => join(folder, name)),
      );
    }
    await rm(top, { recursive: true, force: true });
  }
}
