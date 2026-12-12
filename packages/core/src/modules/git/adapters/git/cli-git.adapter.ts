import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

import { GitAddFailureClient } from "@repo/core/modules/git/adapters/git/git-add-failure.client";
import {
  lines,
  succeeded,
  text,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  branchRefsOf,
  originUrlOf,
  remoteUrlsOf,
} from "@repo/core/modules/git/adapters/git/git-remotes.mapper";
import { GitUncommittedClient } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import {
  branchPlaceOf,
  entriesOf,
  filterOverridesOf,
  removalOf,
} from "@repo/core/modules/git/adapters/git/git-worktree.mapper";
import type {
  AddWorktreeInput,
  FindRepositoryInput,
  GitBranchInput,
  GitBranchPlace,
  GitFailure,
  GitLockInput,
  GitPort,
  GitRemoval,
  GitRemoveInput,
  GitRepository,
  GitRepositoryInput,
  GitUncommitted,
  GitUncommittedInput,
  GitWorktreeEntry,
  GitWorktreePathInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface CliGitAdapterOptions {
  processes: Pick<ProcessService, "run">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment" | "whenUsable">;
  logger: Pick<LoggerPort, "warn">;
  needsDeveloperTools: boolean;
}

interface Invocation {
  git: string;
  args: string[];
  cwd: string;
}

interface InternalOptions {
  timeoutMs?: number;
  maxBytes?: number;
  overrides?: string[];
}

type Filters = string[] | "timed-out" | null;

const READ_TIMEOUT_MS = 10_000;
const ADD_TIMEOUT_MS = 120_000;
const REMOVE_TIMEOUT_MS = 300_000;
const NO_MATCH_EXIT = 1;
const MAX_BYTES = 1024 * 1024;
const LIST_MAX_BYTES = 16 * MAX_BYTES;
const XCODE_SELECT = "/usr/bin/xcode-select";

const INTERNAL_CONFIG = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "safe.bareRepository=explicit",
  "-c",
  "protocol.allow=never",
];

const INTERNAL_ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  LC_ALL: "C",
};

const decoder = new TextDecoder();

async function isRunnableFile(path: string): Promise<boolean> {
  try {
    const [found] = await Promise.all([
      stat(path),
      access(path, constants.X_OK),
    ]);
    return found.isFile();
  } catch {
    return false;
  }
}

export class CliGitAdapter implements GitPort {
  private readonly failures: GitAddFailureClient;

  private readonly changes: GitUncommittedClient;

  public constructor(private readonly options: CliGitAdapterOptions) {
    this.failures = new GitAddFailureClient({
      reads: {
        findRepository: (input) => this.findRepository(input),
        branches: (input) => this.branches(input),
        worktrees: (input) => this.worktrees(input),
        resolves: (input, revision) => this.resolves(input, revision),
      },
      logger: options.logger,
    });
    this.changes = new GitUncommittedClient({
      filters: (invocation, timeoutMs) => this.filtersOf(invocation, timeoutMs),
      read: (invocation, read) => this.internal(invocation, read),
    });
  }

  public async locate(searchPath: string): Promise<string | null> {
    const candidates = searchPath
      .split(":")
      .filter((folder) => isAbsolute(folder))
      .map((folder) => join(folder, "git"));
    const runnable = await Promise.all(candidates.map(isRunnableFile));
    return candidates[runnable.indexOf(true)] ?? null;
  }

  public async developerToolsInstalled(): Promise<boolean> {
    if (!this.options.needsDeveloperTools) {
      return true;
    }
    const ran = await this.launched(
      this.internal({ git: XCODE_SELECT, args: ["-p"], cwd: "/" }),
    );
    return ran !== null && succeeded(ran);
  }

  public async version(executable: string): Promise<string | null> {
    const ran = await this.launched(
      this.internal({ git: executable, args: ["version"], cwd: "/" }),
    );
    return ran !== null && succeeded(ran) ? text(ran.output) : null;
  }

  public async findRepository({
    git,
    folder,
  }: FindRepositoryInput): Promise<GitRepository | null> {
    const ran = await this.internal({
      git,
      args: [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
        "--show-toplevel",
      ],
      cwd: folder,
    });
    if (!succeeded(ran)) {
      return null;
    }
    const [commonDir, topLevel] = text(ran.output).split("\n");
    if (commonDir === undefined || topLevel === undefined) {
      return null;
    }
    const common = resolve(commonDir);
    return { root: common.endsWith("/.git") ? dirname(common) : topLevel };
  }

  public async userName({
    git,
    root,
  }: GitRepositoryInput): Promise<string | null> {
    const ran = await this.user({
      invocation: { git, args: ["config", "--get", "user.name"], cwd: root },
      timeoutMs: READ_TIMEOUT_MS,
    });
    if (!succeeded(ran)) {
      return null;
    }
    const name = text(ran.output);
    return name === "" ? null : name;
  }

  public async remoteUrls({
    git,
    root: cwd,
  }: GitRepositoryInput): Promise<string[]> {
    const args = ["remote", "-v"];
    return remoteUrlsOf(await this.internal({ git, args, cwd }));
  }

  public async originUrl({
    git,
    root: cwd,
  }: GitRepositoryInput): Promise<string | null> {
    const args = ["remote", "get-url", "origin"];
    return originUrlOf(await this.internal({ git, args, cwd }));
  }

  public async defaultBase({
    git,
    root,
  }: GitRepositoryInput): Promise<string | null> {
    for (const ref of ["refs/remotes/origin/HEAD", "HEAD"]) {
      const ran = await this.internal({
        git,
        args: ["symbolic-ref", "--quiet", "--short", ref],
        cwd: root,
      });
      if (succeeded(ran)) {
        return text(ran.output);
      }
    }
    return (await this.resolves({ git, root }, "HEAD")) ? "HEAD" : null;
  }

  public async branches({ git, root }: GitRepositoryInput): Promise<string[]> {
    const ran = await this.internal({
      git,
      args: ["for-each-ref", "--format=%(refname:short)", "refs/heads"],
      cwd: root,
    });
    return succeeded(ran) ? lines(ran) : [];
  }

  public async addWorktree(
    input: AddWorktreeInput,
  ): Promise<GitFailure | null> {
    const { git, root, path, branch, base, lockReason } = input;
    const lock = [
      "--lock",
      "--reason",
      lockReason,
      ...(input.force ? ["-f"] : []),
    ];
    const ran = await this.launched(
      this.user({
        invocation: {
          git,
          args: input.create
            ? [
                "worktree",
                "add",
                "--no-track",
                ...lock,
                "-b",
                branch,
                path,
                base,
              ]
            : ["worktree", "add", ...lock, path, branch],
          cwd: root,
        },
        timeoutMs: ADD_TIMEOUT_MS,
      }),
    );
    if (ran === null) {
      return "unknown";
    }
    if (succeeded(ran)) {
      return null;
    }
    try {
      return await this.failures.explain(input, ran);
    } catch (error) {
      this.options.logger.warn("git worktree add failed, and why is unknown", {
        code: ran.exit.code,
        stderr: text(ran.stderr),
        err: error,
      });
      return "unknown";
    }
  }

  public async worktrees({
    git,
    root,
  }: GitRepositoryInput): Promise<GitWorktreeEntry[] | null> {
    const ran = await this.internal(
      { git, args: ["worktree", "list", "--porcelain", "-z"], cwd: root },
      { maxBytes: LIST_MAX_BYTES },
    );
    return succeeded(ran) ? entriesOf(decoder.decode(ran.output)) : null;
  }

  public async lockWorktree({
    git,
    root,
    path,
    reason,
  }: GitLockInput): Promise<boolean> {
    const ran = await this.internal({
      git,
      args: ["worktree", "lock", "--reason", reason, path],
      cwd: root,
    });
    return succeeded(ran);
  }

  public async unlockWorktree({
    git,
    root,
    path,
  }: GitWorktreePathInput): Promise<boolean> {
    const ran = await this.internal({
      git,
      args: ["worktree", "unlock", path],
      cwd: root,
    });
    return succeeded(ran);
  }

  public async removeWorktree({
    git,
    root,
    path,
    force,
  }: GitRemoveInput): Promise<GitRemoval> {
    const invocation = {
      git,
      args: ["worktree", "remove", ...(force ? ["--force"] : []), path],
      cwd: root,
    };
    const ran = await this.internal(invocation, {
      timeoutMs: REMOVE_TIMEOUT_MS,
      overrides: await this.filterOverrides(invocation),
    });
    if (succeeded(ran)) {
      return "removed";
    }
    this.options.logger.warn("git worktree remove failed", {
      code: ran.exit.code,
      timedOut: ran.timedOut,
      stderr: text(ran.stderr),
    });
    return ran.timedOut ? "timed-out" : removalOf(text(ran.stderr));
  }

  public async uncommitted(
    input: GitUncommittedInput,
  ): Promise<GitUncommitted> {
    return this.changes.list(input);
  }

  public async branchPlace({
    git,
    root,
    branch,
  }: GitBranchInput): Promise<GitBranchPlace | null> {
    const listed = await this.internal({ git, args: ["remote"], cwd: root });
    const remotes = succeeded(listed) ? lines(listed) : null;
    const refs = branchRefsOf(branch, remotes ?? []);
    const ran = await this.internal({
      git,
      args: ["for-each-ref", "--format=%(refname)", ...refs],
      cwd: root,
    });
    if (remotes === null || !succeeded(ran)) {
      throw unreadError("git could not read where the branch is", ran);
    }
    return branchPlaceOf({ branch, remotes, found: lines(ran) });
  }

  public async head({ git, root }: GitRepositoryInput): Promise<string | null> {
    const ran = await this.internal({
      git,
      args: ["rev-parse", "--verify", "--quiet", "HEAD"],
      cwd: root,
    });
    return succeeded(ran) ? text(ran.output) : null;
  }

  private async resolves(
    { git, root }: GitRepositoryInput,
    revision: string,
  ): Promise<boolean> {
    const ran = await this.internal({
      git,
      args: ["rev-parse", "--verify", "--quiet", revision],
      cwd: root,
    });
    return succeeded(ran);
  }

  private async launched(
    running: Promise<RunOutput>,
  ): Promise<RunOutput | null> {
    try {
      return await running;
    } catch (error) {
      this.options.logger.warn("git could not be launched", { err: error });
      return null;
    }
  }

  private async internal(
    invocation: Invocation,
    options: InternalOptions = {},
  ): Promise<RunOutput> {
    await this.options.shell.whenUsable();
    const inherited = this.options.shell.agentEnvironment({});
    const env = Object.fromEntries(
      Object.entries(inherited).filter(([name]) => !name.startsWith("GIT_")),
    );
    const config = invocation.git === XCODE_SELECT ? [] : INTERNAL_CONFIG;
    return this.run({
      invocation,
      config: [...config, ...(options.overrides ?? [])],
      env: { ...env, ...INTERNAL_ENV },
      timeoutMs: options.timeoutMs ?? READ_TIMEOUT_MS,
      maxBytes: options.maxBytes ?? MAX_BYTES,
    });
  }

  private async filterOverrides(invocation: Invocation): Promise<string[]> {
    const overrides = await this.filtersOf(invocation, READ_TIMEOUT_MS);
    if (Array.isArray(overrides)) {
      return overrides;
    }
    throw new Error("git could not read the repository's filters", {
      cause: { read: overrides ?? "failed" },
    });
  }

  private async filtersOf(
    { git, cwd }: Invocation,
    timeoutMs: number,
  ): Promise<Filters> {
    const ran = await this.internal(
      {
        git,
        args: ["config", "-z", "--name-only", "--get-regexp", "^filter\\."],
        cwd,
      },
      { timeoutMs },
    );
    if (succeeded(ran)) {
      return filterOverridesOf(decoder.decode(ran.output));
    }
    if (ran.timedOut) {
      return "timed-out";
    }
    return ran.exit.code === NO_MATCH_EXIT ? [] : null;
  }

  private async user({
    invocation,
    timeoutMs,
  }: {
    invocation: Invocation;
    timeoutMs: number;
  }): Promise<RunOutput> {
    await this.options.shell.whenUsable();
    return this.run({
      invocation,
      config: [],
      env: this.options.shell.agentEnvironment({
        LANGUAGE: "C",
        GIT_TERMINAL_PROMPT: "0",
      }),
      timeoutMs,
      maxBytes: MAX_BYTES,
    });
  }

  private async run({
    invocation,
    config,
    env,
    timeoutMs,
    maxBytes,
  }: {
    invocation: Invocation;
    config: readonly string[];
    env: Record<string, string>;
    timeoutMs: number;
    maxBytes: number;
  }): Promise<RunOutput> {
    return this.options.processes.run({
      owner: { kind: "git", id: invocation.args[0] ?? "git" },
      command: invocation.git,
      args: [...config, ...invocation.args],
      cwd: invocation.cwd,
      env,
      timeoutMs,
      maxBytes,
    });
  }
}
