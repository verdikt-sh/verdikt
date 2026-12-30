import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import type { GitCommitRuns } from "@repo/core/modules/git/adapters/git/git-commit.client";
import {
  nestedIn,
  WORKTREE_START,
} from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import {
  CHANGE_DATE_TRUSTED,
  type GitIndexClient,
  indexApart,
} from "@repo/core/modules/git/adapters/git/git-index.client";
import type { GitLeftWorkClient } from "@repo/core/modules/git/adapters/git/git-left-work.client";
import {
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  GitRepositoryInput,
  GitRevisionInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export const WRITE_TIMEOUT_MS = 120_000;
export const LIST_MAX_BYTES = 16 * 1024 * 1024;

interface GitNestedRuns {
  write(repo: GitRepositoryInput, args: string[]): Promise<RunOutput>;
  run: GitCommitRuns;
  commitOf(input: GitRevisionInput): Promise<string | null>;
  leftWork: GitLeftWorkClient;
  indexes: GitIndexClient;
}

async function isMade(path: string): Promise<"made" | "missing" | "unknown"> {
  try {
    await lstat(path);
    return "made";
  } catch (error) {
    return isMissing(error) ? "missing" : "unknown";
  }
}

export class GitNestedClient {
  public constructor(private readonly runs: GitNestedRuns) {}

  public async areElsewhere(
    { git, root }: GitRepositoryInput,
    tree: string,
  ): Promise<boolean> {
    const listed = await this.runs.write({ git, root }, [
      "ls-tree",
      "-r",
      "-z",
      tree,
    ]);
    if (!succeeded(listed) || listed.truncated) {
      return false;
    }
    for (const path of nestedIn(listed.output)) {
      const nested = join(root, path);
      const at = { git, root: nested };
      const made = await isMade(join(nested, ".git"));
      if (
        made === "unknown" ||
        (made === "made" &&
          !(await this.isElsewhere(
            at,
            await this.startedAt({ git, root }, path),
          )))
      ) {
        return false;
      }
    }
    return true;
  }

  private async startedAt(
    repo: GitRepositoryInput,
    path: string,
  ): Promise<string | null> {
    const ran = await this.runs.write(repo, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${WORKTREE_START}:${path}`,
    ]);
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async isElsewhere(
    nested: GitRepositoryInput,
    start: string | null,
  ): Promise<boolean> {
    const changed = await this.changedIn(nested);
    const known =
      start === null
        ? null
        : await this.runs.commitOf({ ...nested, revision: start });
    const unpushed = await this.runs.leftWork.unpushedTips(nested, known);
    const stash = await this.runs.write(nested, ["for-each-ref", "refs/stash"]);
    return (
      changed !== null &&
      succeeded(changed) &&
      succeeded(stash) &&
      changed.output.length === 0 &&
      unpushed?.length === 0 &&
      stash.output.length === 0
    );
  }

  private changedIn(nested: GitRepositoryInput): Promise<RunOutput | null> {
    const status = {
      git: nested.git,
      args: [
        "status",
        "--porcelain",
        "-z",
        "--ignore-submodules=none",
        "--untracked-files=all",
      ],
      cwd: nested.root,
    };
    return this.runs.indexes.apart(async (index) => {
      const known = await this.runs.indexes.copied(nested, index);
      const filters = await this.runs.run.filters(status);
      if (
        known &&
        (await this.runs.indexes.looksAgain(nested, {
          index,
          overrides: filters,
        })) === null
      ) {
        return null;
      }
      return this.runs.run.run(status, {
        timeoutMs: WRITE_TIMEOUT_MS,
        maxBytes: LIST_MAX_BYTES,
        overrides: [...filters, ...CHANGE_DATE_TRUSTED],
        ...(known ? { env: indexApart(index) } : {}),
      });
    });
  }
}
