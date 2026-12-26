import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { GitIgnoredInput } from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import type { WriteCall } from "@repo/core/modules/git/adapters/git/git-commit.client";
import {
  type GitIndexClient,
  nulList,
} from "@repo/core/modules/git/adapters/git/git-index.client";
import {
  pathsIn,
  succeeded,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const RULES = ":(glob)**/.gitignore";
const NONE_IGNORED_EXIT = 1;

export interface GitIgnoreRuns {
  indexes: GitIndexClient;
  write(repo: GitRepositoryInput, call: WriteCall): Promise<RunOutput>;
}

export class GitIgnoreClient {
  public constructor(private readonly options: GitIgnoreRuns) {}

  public async ignoredIn({
    commit,
    paths,
    ...repo
  }: GitIgnoredInput): Promise<string[]> {
    if (paths.length === 0) {
      return [];
    }
    return this.options.indexes.apart(async (index) => {
      const rules = join(dirname(index), "rules");
      await mkdir(rules);
      const env = { GIT_INDEX_FILE: index };
      await this.read(repo, { args: ["read-tree", commit], env });
      const { output } = await this.read(repo, {
        args: ["ls-files", "-z", "--", RULES],
        env,
      });
      await this.read(repo, {
        args: ["checkout-index", `--prefix=${rules}/`, "-z", "--stdin"],
        input: output,
        env,
      });
      const ran = await this.options.write(repo, {
        args: ["check-ignore", "--no-index", "-z", "--stdin"],
        input: nulList(paths),
        env: { ...env, GIT_WORK_TREE: rules },
      });
      if (!succeeded(ran) && ran.exit.code !== NONE_IGNORED_EXIT) {
        throw unreadError("git could not tell the files a commit ignores", ran);
      }
      return pathsIn(ran);
    });
  }

  private async read(
    repo: GitRepositoryInput,
    call: WriteCall,
  ): Promise<RunOutput> {
    const ran = await this.options.write(repo, call);
    if (!succeeded(ran)) {
      throw unreadError("git could not read the ignore rules of a commit", ran);
    }
    return ran;
  }
}
