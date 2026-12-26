import { copyFile, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import {
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const encoder = new TextEncoder();

export function nulList(paths: readonly string[]): Uint8Array {
  return encoder.encode(paths.map((path) => `${path}\0`).join(""));
}

export class GitIndexClient {
  public constructor(
    private readonly write: (
      repo: GitRepositoryInput,
      args: string[],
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
}
