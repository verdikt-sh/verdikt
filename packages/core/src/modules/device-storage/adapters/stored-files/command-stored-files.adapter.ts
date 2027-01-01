import type { Stats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import {
  duSizes,
  duSizesAmong,
} from "@repo/core/modules/device-storage/adapters/stored-files/du-output.mapper";
import type {
  NamedInFolders,
  PathsInFolder,
  StoredFilesPort,
} from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";

const PATHS_AT_ONCE = 200;
const RUNS_AT_ONCE = 2;
const RUN_TIMEOUT_MS = 600_000;
const OUTPUT_MAX_BYTES = 67_108_864;
const BLOCKS_IN_1K = 2;
const DEEPEST_IN_ONE_WALK = 4;
const LOWEST_PRIORITY = "19";
const COMMANDS_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

interface Lane {
  running: number;
  waiting: (() => void)[];
}

function depthOf(path: string): number {
  return path.split("/").length;
}

function namedAs(name: string): string[] {
  return name.includes("/") ? ["-ipath", `*/${name}`] : ["-iname", name];
}

export class CommandStoredFilesAdapter implements StoredFilesPort {
  private readonly walks: Lane = { running: 0, waiting: [] };
  private readonly lists: Lane = { running: 0, waiting: [] };

  public constructor(private readonly processes: Pick<ProcessService, "run">) {}

  public async bytesOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return this.sizesAmong(this.lists, paths);
  }

  public async bytesInside({
    folder,
    paths,
  }: PathsInFolder): Promise<ReadonlyMap<string, number>> {
    const places = [folder, ...paths.map((path) => join(folder, path))];
    this.batchesOf(places);
    const depth = paths
      .map(depthOf)
      .filter((one) => one <= DEEPEST_IN_ONE_WALK)
      .reduce((deepest, one) => Math.max(deepest, one), 0);
    const output = await this.measured(this.walks, [
      "-kl",
      "-d",
      String(depth),
      "--",
      folder,
    ]);
    const sizes = duSizesAmong(output, new Set(places));
    const { files, folders } = await this.sortedOut(
      places.filter((path) => !sizes.has(path)),
    );
    const deeper = await this.sizesAmong(this.walks, folders);
    return new Map([...sizes, ...files, ...deeper]);
  }

  public async writtenAtOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    const written = await inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path): Promise<[string, number][]> => {
        const file = await this.statOf(path);
        return file === null ? [] : [[path, Math.round(file.mtimeMs)]];
      },
    });
    return new Map(written.flat());
  }

  public async namesIn(folder: string): Promise<string[]> {
    try {
      return (await readdir(folder)).toSorted();
    } catch (error) {
      if (isNotThere(error)) {
        return [];
      }
      throw error;
    }
  }

  public async namedIn({ folders, names }: NamedInFolders): Promise<string[]> {
    if (names.length === 0) {
      return [];
    }
    const isNamed = names.flatMap((name, index) => [
      ...(index === 0 ? [] : ["-o"]),
      ...namedAs(name.replaceAll(/[\\?[\]]/gu, "\\$&")),
    ]);
    const found = await Promise.all(
      this.batchesOf(folders).map(async (batch) => {
        const ran = await this.run(this.walks, [
          "find",
          ...batch,
          "-xdev",
          "(",
          ...isNamed,
          ")",
          "-print0",
        ]);
        if (ran.timedOut || ran.truncated || ran.exit.code === null) {
          throw new Error(
            "Stored files could not be looked through to the end",
          );
        }
        return new TextDecoder().decode(ran.output).split("\0");
      }),
    );
    return found.flat().filter((path) => path !== "");
  }

  public async remove(paths: readonly string[]): Promise<void> {
    for (const batch of this.batchesOf(paths)) {
      const ran = await this.run(this.lists, ["rm", "-rf", "--", ...batch]);
      if (ran.exit.code !== 0) {
        throw new Error(`Stored files could not be removed: ${this.said(ran)}`);
      }
    }
  }

  private batchesOf(paths: readonly string[]): string[][] {
    const unique = [...new Set(paths)];
    if (unique.some((path) => !path.startsWith("/") || path === "/")) {
      throw new Error("A stored file is named by its absolute path");
    }
    return Array.from(
      { length: Math.ceil(unique.length / PATHS_AT_ONCE) },
      (_, index) =>
        unique.slice(index * PATHS_AT_ONCE, (index + 1) * PATHS_AT_ONCE),
    );
  }

  private async sortedOut(
    paths: readonly string[],
  ): Promise<{ files: [string, number][]; folders: string[] }> {
    const found = await inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path) => {
        const file = await this.statOf(path);
        return { path, file };
      },
    });
    return {
      files: found.flatMap(({ path, file }): [string, number][] =>
        file === null || file.isDirectory()
          ? []
          : [[path, Math.ceil(file.blocks / BLOCKS_IN_1K) * 1024]],
      ),
      folders: found.flatMap(({ path, file }) =>
        file?.isDirectory() === true ? [path] : [],
      ),
    };
  }

  private async statOf(path: string): Promise<Stats | null> {
    try {
      return await lstat(path);
    } catch (error) {
      if (isNotThere(error)) {
        return null;
      }
      throw error;
    }
  }

  private async sizesAmong(
    lane: Lane,
    paths: readonly string[],
  ): Promise<Map<string, number>> {
    const sizes = await Promise.all(
      this.batchesOf(paths).map(async (batch) =>
        duSizes(await this.measured(lane, ["-skl", "--", ...batch]), batch),
      ),
    );
    return new Map(sizes.flatMap((found) => [...found]));
  }

  private async measured(lane: Lane, args: string[]): Promise<string> {
    const ran = await this.run(lane, ["du", ...args]);
    if (ran.timedOut || ran.truncated || ran.exit.code === null) {
      throw new Error("Stored files could not be measured to the end");
    }
    return new TextDecoder().decode(ran.output);
  }

  private async run(lane: Lane, command: string[]): Promise<RunOutput> {
    while (lane.running >= RUNS_AT_ONCE) {
      const { promise, resolve } = Promise.withResolvers<void>();
      lane.waiting.push(resolve);
      await promise;
    }
    lane.running += 1;
    try {
      return await this.processes.run({
        owner: { kind: "stored-files", id: command[0] ?? "du" },
        command: "nice",
        args: ["-n", LOWEST_PRIORITY, ...command],
        cwd: "/",
        env: { PATH: COMMANDS_PATH, LC_ALL: "C.UTF-8" },
        timeoutMs: RUN_TIMEOUT_MS,
        maxBytes: OUTPUT_MAX_BYTES,
      });
    } finally {
      lane.running -= 1;
      lane.waiting.shift()?.();
    }
  }

  private said({ stderr }: RunOutput): string {
    return new TextDecoder().decode(stderr).trim();
  }
}
