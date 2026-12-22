import type { GitAddFailureClient } from "@repo/core/modules/git/adapters/git/git-add-failure.client";
import { isThere } from "@repo/core/modules/git/adapters/git/git-add-failure.client";
import { WORKTREE_START } from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import {
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  AddDetachedWorktreeInput,
  GitRemoval,
  GitRemoveInput,
  GitSetRefInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export interface GitDetachedWorktreeClientOptions {
  add: (input: AddDetachedWorktreeInput) => Promise<RunOutput | null>;
  remove: (input: GitRemoveInput) => Promise<GitRemoval>;
  setRef: (input: GitSetRefInput) => Promise<boolean>;
  failures: Pick<GitAddFailureClient, "isRegistered">;
  logger: Pick<LoggerPort, "warn">;
}

export class GitDetachedWorktreeClient {
  public constructor(
    private readonly options: GitDetachedWorktreeClientOptions,
  ) {}

  public async add(input: AddDetachedWorktreeInput): Promise<boolean> {
    const wasThere = await isThere(input.path);
    const ran = await this.options.add(input);
    if (ran === null) {
      return false;
    }
    if (!succeeded(ran)) {
      this.options.logger.warn("git worktree add --detach failed", {
        code: ran.exit.code,
        timedOut: ran.timedOut,
        stderr: text(ran.stderr),
      });
      if (wasThere || !(await this.madeWhole(input, ran))) {
        return false;
      }
    }
    const { git, path } = input;
    await this.options.setRef({
      git,
      root: path,
      ref: WORKTREE_START,
      commit: "HEAD",
    });
    return true;
  }

  private async madeWhole(
    input: AddDetachedWorktreeInput,
    { exit, timedOut }: RunOutput,
  ): Promise<boolean> {
    if (!(await this.options.failures.isRegistered(input))) {
      return false;
    }
    if (!timedOut && exit.code !== null) {
      return true;
    }
    const { git, root, path } = input;
    await this.options.remove({ git, root, path, force: "even-locked" });
    return false;
  }
}
