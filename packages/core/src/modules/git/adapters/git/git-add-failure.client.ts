import { realpath, stat } from "node:fs/promises";

import { startOfErrors } from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  AddWorktreeInput,
  FindRepositoryInput,
  GitFailure,
  GitRepository,
  GitRepositoryInput,
  GitWorktreeEntry,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export interface GitAddFailureReads {
  findRepository(input: FindRepositoryInput): Promise<GitRepository | null>;
  branches(input: GitRepositoryInput): Promise<string[]>;
  worktrees(input: GitRepositoryInput): Promise<GitWorktreeEntry[] | null>;
  resolves(input: GitRepositoryInput, revision: string): Promise<boolean>;
}

export interface GitAddFailureClientOptions {
  reads: GitAddFailureReads;
  logger: Pick<LoggerPort, "warn">;
}

export async function isThere(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function clashes(wanted: string, existing: string): boolean {
  const [shorter, longer] =
    wanted.length <= existing.length ? [wanted, existing] : [existing, wanted];
  return shorter === longer || longer.startsWith(`${shorter}/`);
}

export class GitAddFailureClient {
  public constructor(private readonly options: GitAddFailureClientOptions) {}

  public async explain(
    input: AddWorktreeInput,
    ran: RunOutput,
  ): Promise<GitFailure | null> {
    const stderr = startOfErrors(ran);
    if (!input.force && (await this.isRegistered(input))) {
      this.options.logger.warn("git worktree add failed after its checkout", {
        code: ran.exit.code,
        stderr,
      });
      return null;
    }
    this.options.logger.warn("git worktree add failed", {
      code: ran.exit.code,
      timedOut: ran.timedOut,
      stderr,
    });
    return ran.timedOut ? "timed-out" : this.failureOf(input);
  }

  private async failureOf(input: AddWorktreeInput): Promise<GitFailure> {
    const { git, root, path, base, branch } = input;
    const { reads } = this.options;
    if (
      !(await isThere(root)) ||
      (await reads.findRepository({ git, folder: root })) === null
    ) {
      return "repo-missing";
    }
    const startsAtBase = input.create || branch === null;
    if (startsAtBase && !(await reads.resolves(input, `${base}^{commit}`))) {
      return "base-missing";
    }
    if (await isThere(path)) {
      return "path-taken";
    }
    return (await this.branchTaken(input)) ? "branch-unavailable" : "unknown";
  }

  private async branchTaken(input: AddWorktreeInput): Promise<boolean> {
    const { reads } = this.options;
    if (input.branch === null) {
      return false;
    }
    if (!input.create) {
      const entries = await reads.worktrees(input);
      return (entries ?? []).some(({ branch }) => branch === input.branch);
    }
    const wanted = input.branch.toLowerCase();
    const taken = await reads.branches(input);
    return taken.some((name) => clashes(wanted, name.toLowerCase()));
  }

  public async isRegistered(
    input: GitRepositoryInput & { path: string },
  ): Promise<boolean> {
    const { path } = input;
    if (!(await isThere(path))) {
      return false;
    }
    const [entries, real] = await Promise.all([
      this.options.reads.worktrees(input),
      realpath(path),
    ]);
    return (entries ?? []).some(
      (entry) => entry.path === real || entry.path === path,
    );
  }
}
