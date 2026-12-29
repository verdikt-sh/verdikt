import { copyFile, lstat, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { inBatches } from "@repo/core/libs/async/in-batches";
import { isMissing, isNotThere } from "@repo/core/libs/fs/fs-errors";
import {
  pathsIn,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export const CHANGE_DATE_TRUSTED = [
  "-c",
  "core.trustctime=true",
  "-c",
  "core.checkStat=default",
];

export const FULL_INDEX = {
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "index.sparse",
  GIT_CONFIG_VALUE_0: "false",
};

const ASSUME_UNCHANGED_TAG = /^[a-z]/u;
const SKIP_WORKTREE_TAG = /^s/iu;
const TAG_LENGTH = 2;
const LOOKED_AT_ONCE = 256;

export interface GitIndexCallInput {
  args: string[];
  input?: Uint8Array;
  env?: Record<string, string>;
  overrides?: string[];
}

const encoder = new TextEncoder();

async function isThere(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isNotThere(error)) {
      return false;
    }
    throw error;
  }
}

export function indexApart(index: string): Record<string, string> {
  return { ...FULL_INDEX, GIT_INDEX_FILE: index };
}

export function nulList(paths: readonly string[]): Uint8Array {
  return encoder.encode(paths.map((path) => `${path}\0`).join(""));
}

export class GitIndexClient {
  public constructor(
    private readonly write: (
      repo: GitRepositoryInput,
      call: string[] | GitIndexCallInput,
    ) => Promise<RunOutput>,
  ) {}

  public async apart<T>(work: (index: string) => Promise<T>): Promise<T> {
    const folder = await mkdtemp(join(tmpdir(), "verdikt-index-"));
    try {
      return await work(join(folder, "index"));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  public async copied(
    repo: GitRepositoryInput,
    index: string,
  ): Promise<boolean> {
    const found = await this.write(repo, ["rev-parse", "--git-path", "index"]);
    if (!succeeded(found)) {
      return false;
    }
    const from = resolve(repo.root, text(found.output));
    try {
      const { atime, mtimeMs } = await stat(from);
      await copyFile(from, index);
      await utimes(index, atime, Math.floor(mtimeMs / 1000));
      return true;
    } catch (error) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  }

  public async looksAgain(
    repo: GitRepositoryInput,
    { index, overrides = [] }: { index: string; overrides?: string[] },
  ): Promise<string[] | null> {
    const env = indexApart(index);
    const listed = await this.write(repo, {
      args: ["ls-files", "-v", "-z"],
      env,
    });
    if (!succeeded(listed)) {
      return null;
    }
    const tagged = pathsIn(listed);
    const pathsOf = (tag: RegExp): string[] =>
      tagged
        .filter((line) => tag.test(line))
        .map((line) => line.slice(TAG_LENGTH));
    const skipped = pathsOf(SKIP_WORKTREE_TAG);
    const there = await inBatches(skipped, {
      size: LOOKED_AT_ONCE,
      map: (path) => isThere(join(repo.root, path)),
    });
    const cleared: [string, string[]][] = [
      ["--no-assume-unchanged", pathsOf(ASSUME_UNCHANGED_TAG)],
      ["--no-skip-worktree", skipped.filter((_, at) => there[at] === true)],
    ];
    for (const [flag, paths] of cleared) {
      if (
        paths.length > 0 &&
        !succeeded(
          await this.write(repo, {
            args: ["update-index", flag, "-z", "--stdin"],
            input: nulList(paths),
            env,
            overrides,
          }),
        )
      ) {
        return null;
      }
    }
    return skipped.filter((_, at) => there[at] !== true);
  }
}
