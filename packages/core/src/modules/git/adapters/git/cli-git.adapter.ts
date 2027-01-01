import { dirname, resolve } from "node:path";

import { GitAddFailureClient } from "@repo/core/modules/git/adapters/git/git-add-failure.client";
import { GitBaseClient } from "@repo/core/modules/git/adapters/git/git-base.client";
import { GitCommitClient } from "@repo/core/modules/git/adapters/git/git-commit.client";
import { GitDetachedWorktreeClient } from "@repo/core/modules/git/adapters/git/git-detached-worktree.client";
import {
  GitExecutableClient,
  MAX_BYTES,
  READ_TIMEOUT_MS,
} from "@repo/core/modules/git/adapters/git/git-executable.client";
import { GitIgnoredClient } from "@repo/core/modules/git/adapters/git/git-ignored.client";
import {
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  originUrlOf,
  remoteUrlsOf,
} from "@repo/core/modules/git/adapters/git/git-remotes.mapper";
import { GitTreeClient } from "@repo/core/modules/git/adapters/git/git-tree.client";
import { GitUncommittedClient } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import {
  entriesOf,
  removalOf,
} from "@repo/core/modules/git/adapters/git/git-worktree.mapper";
import type {
  AddDetachedWorktreeInput,
  AddWorktreeInput,
  FindRepositoryInput,
  GitBetweenInput,
  GitCommitTreeInput,
  GitChange,
  GitChangedFilesInput,
  GitMerge,
  GitMergeInput,
  GitRefPrefixInput,
  GitResetHeadInput,
  GitRevisionInput,
  GitSetRefInput,
  GitSnapshotInput,
  GitTakePathsInput,
  GitBranchInput,
  GitBaseRef,
  GitBranchPlace,
  GitBranchRef,
  GitFetchInput,
  GitRefInput,
  GitFailure,
  GitLockInput,
  GitPort,
  GitRemoval,
  GitRemoveInput,
  GitRepository,
  GitRepositoryInput,
  GitTreeBlob,
  GitPathsInput,
  GitTreeFile,
  GitTreeFileInput,
  GitRestoreInput,
  GitTreeFilesInput,
  GitUncommitted,
  GitUncommittedInput,
  GitWorktreeEntry,
  GitWorktreePathInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface CliGitAdapterOptions {
  processes: Pick<ProcessService, "run">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment" | "whenUsable">;
  logger: Pick<LoggerPort, "warn">;
  needsDeveloperTools: boolean;
}

const ADD_TIMEOUT_MS = 120_000;
const FETCH_TIMEOUT_MS = 120_000;
const REMOVE_TIMEOUT_MS = 300_000;
const LIST_MAX_BYTES = 16 * MAX_BYTES;

const decoder = new TextDecoder();

function forceArgsOf(force: GitRemoveInput["force"]): string[] {
  if (force === "even-locked") {
    return ["--force", "--force"];
  }
  return force ? ["--force"] : [];
}

function addArgsOf({
  path,
  branch,
  base,
  lockReason,
  create,
  force,
}: AddWorktreeInput): string[] {
  const lock = ["--lock", "--reason", lockReason, ...(force ? ["-f"] : [])];
  if (branch === null) {
    return ["worktree", "add", ...lock, "--detach", path, base];
  }
  return create
    ? ["worktree", "add", "--no-track", ...lock, "-b", branch, path, base]
    : ["worktree", "add", ...lock, path, branch];
}

export class CliGitAdapter implements GitPort {
  private readonly failures: GitAddFailureClient;
  private readonly detached: GitDetachedWorktreeClient;
  private readonly changes: GitUncommittedClient;
  private readonly bases: GitBaseClient;
  private readonly trees: GitTreeClient;
  public readonly ignored: GitIgnoredClient;
  private readonly executable: GitExecutableClient;

  private readonly commits: GitCommitClient;

  public constructor(private readonly options: CliGitAdapterOptions) {
    this.executable = new GitExecutableClient(options);
    this.failures = new GitAddFailureClient({
      reads: {
        findRepository: (input) => this.findRepository(input),
        branches: (input) => this.branches(input),
        worktrees: (input) => this.worktrees(input),
        resolves: (input, revision) => this.resolves(input, revision),
      },
      logger: options.logger,
    });
    this.detached = new GitDetachedWorktreeClient({
      add: ({ git, root, path, commit }) =>
        this.executable.launched(
          this.executable.user({
            invocation: {
              git,
              args: ["worktree", "add", "--detach", path, commit],
              cwd: root,
            },
            timeoutMs: ADD_TIMEOUT_MS,
          }),
        ),
      remove: (input) => this.removeWorktree(input),
      setRef: (input) => this.setRef(input),
      failures: this.failures,
      logger: options.logger,
    });
    this.changes = new GitUncommittedClient({
      filters: (invocation, timeoutMs) =>
        this.executable.filters(invocation, timeoutMs),
      read: (invocation, read) => this.executable.internal(invocation, read),
    });
    this.bases = new GitBaseClient({
      read: (invocation) => this.executable.internal(invocation),
    });
    this.trees = new GitTreeClient({
      read: (invocation, read) =>
        this.executable.internal(invocation, {
          ...read,
          maxBytes: LIST_MAX_BYTES,
        }),
    });
    this.ignored = new GitIgnoredClient(this.executable);
    this.commits = new GitCommitClient({
      run: (invocation, run) => this.executable.internal(invocation, run),
      filters: (invocation) => this.executable.filterOverrides(invocation),
      isDone: (repo, step) => this.executable.isSnapshotStepDone(repo, step),
    });
  }

  public locate(searchPath: string): Promise<string | null> {
    return this.executable.locate(searchPath);
  }

  public developerToolsInstalled(): Promise<boolean> {
    return this.executable.developerToolsInstalled();
  }

  public version(executable: string): Promise<string | null> {
    return this.executable.version(executable);
  }

  public async findRepository({
    git,
    folder,
  }: FindRepositoryInput): Promise<GitRepository | null> {
    const ran = await this.executable.internal({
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
    const ran = await this.executable.user({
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
    return remoteUrlsOf(await this.executable.internal({ git, args, cwd }));
  }

  public async originUrl({
    git,
    root: cwd,
  }: GitRepositoryInput): Promise<string | null> {
    const args = ["remote", "get-url", "origin"];
    return originUrlOf(await this.executable.internal({ git, args, cwd }));
  }

  public defaultBase(input: GitRepositoryInput): Promise<string | null> {
    return this.bases.defaultBase(input);
  }

  public branches(input: GitRepositoryInput): Promise<string[]> {
    return this.bases.branches(input);
  }

  public async addWorktree(
    input: AddWorktreeInput,
  ): Promise<GitFailure | null> {
    const { git, root } = input;
    const ran = await this.executable.launched(
      this.executable.user({
        invocation: {
          git,
          args: addArgsOf(input),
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

  public addDetachedWorktree(
    input: AddDetachedWorktreeInput,
  ): Promise<boolean> {
    return this.detached.add(input);
  }

  public async worktrees({
    git,
    root,
  }: GitRepositoryInput): Promise<GitWorktreeEntry[] | null> {
    const ran = await this.executable.internal(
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
    const ran = await this.executable.internal({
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
    const ran = await this.executable.internal({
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
      args: ["worktree", "remove", ...forceArgsOf(force), path],
      cwd: root,
    };
    const ran = await this.executable.internal(invocation, {
      timeoutMs: REMOVE_TIMEOUT_MS,
      overrides: await this.executable.filterOverrides(invocation),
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

  public uncommitted(input: GitUncommittedInput): Promise<GitUncommitted> {
    return this.changes.list(input);
  }

  public branchRefs(input: GitRepositoryInput): Promise<GitBranchRef[]> {
    return this.bases.branchRefs(input);
  }

  public refAt(input: GitRefInput): Promise<GitBaseRef | null> {
    return this.bases.refAt(input);
  }

  public branchPlace(input: GitBranchInput): Promise<GitBranchPlace | null> {
    return this.bases.branchPlace(input);
  }

  public head(input: GitRepositoryInput): Promise<string | null> {
    return this.bases.head(input);
  }

  public currentBranch(input: GitRepositoryInput): Promise<string | null> {
    return this.bases.currentBranch(input);
  }

  public restoreFiles(input: GitRestoreInput): Promise<boolean> {
    return this.commits.restoreFiles(input);
  }

  public baseRef(input: GitRepositoryInput): Promise<GitBaseRef | null> {
    return this.bases.baseRef(input);
  }

  public mergeBase(input: GitBetweenInput): Promise<string | null> {
    return this.bases.mergeBase(input);
  }

  public remoteRefsFolder(input: GitRepositoryInput): Promise<string | null> {
    return this.bases.remoteRefsFolder(input);
  }

  public treeFiles(input: GitTreeFilesInput): Promise<GitTreeFile[] | null> {
    return this.trees.files(input);
  }

  public ignoredPaths(input: GitPathsInput): Promise<Set<string> | null> {
    return this.trees.ignored(input);
  }

  public heldFiles(input: GitPathsInput): Promise<Set<string> | null> {
    return this.trees.held(input);
  }

  public setAsideFiles(input: GitPathsInput): Promise<Set<string> | null> {
    return this.trees.setAside(input);
  }

  public recasedFiles(
    input: GitChangedFilesInput,
  ): Promise<Set<string> | null> {
    return this.trees.recased(input);
  }

  public async changedFiles(
    input: GitChangedFilesInput,
  ): Promise<Set<string> | null> {
    const [changed, setAside] = await Promise.all([
      this.commits.changedFiles(input),
      this.trees.setAside(input),
    ]);
    return changed && setAside && new Set([...changed, ...setAside]);
  }

  public treeFile(input: GitTreeFileInput): Promise<GitTreeBlob | null> {
    return this.trees.file(input);
  }

  public async fetch({ git, root, remote }: GitFetchInput): Promise<boolean> {
    const ran = await this.executable.launched(
      this.executable.user({
        invocation: {
          git,
          args: ["fetch", "--quiet", "--no-tags", remote],
          cwd: root,
        },
        timeoutMs: FETCH_TIMEOUT_MS,
      }),
    );
    if (ran === null || !succeeded(ran)) {
      this.options.logger.warn("git could not fetch a remote", {
        remote,
        code: ran?.exit.code ?? null,
        timedOut: ran?.timedOut ?? false,
        stderr: ran === null ? "" : text(ran.stderr),
      });
      return false;
    }
    return true;
  }

  public snapshot(input: GitSnapshotInput): Promise<string | null> {
    return this.commits.snapshot(input);
  }

  public setRef(input: GitSetRefInput): Promise<boolean> {
    return this.commits.setRef(input);
  }

  public deleteRefs(input: GitRefPrefixInput): Promise<boolean> {
    return this.commits.deleteRefs(input);
  }

  public changesBetween(input: GitBetweenInput): Promise<GitChange[] | null> {
    return this.commits.changesBetween(input);
  }

  public mergeTrees(input: GitMergeInput): Promise<GitMerge> {
    return this.commits.mergeTrees(input);
  }

  public takePaths(input: GitTakePathsInput): Promise<string | null> {
    return this.commits.takePaths(input);
  }

  public writeTree(input: GitBetweenInput): Promise<boolean> {
    return this.commits.writeTree(input);
  }

  public commitTree(input: GitCommitTreeInput): Promise<string | null> {
    return this.commits.commitTree(input);
  }

  public resetHead(input: GitResetHeadInput): Promise<boolean> {
    return this.commits.resetHead(input);
  }

  public commitOf(input: GitRevisionInput): Promise<string | null> {
    return this.commits.commitOf(input);
  }

  private async resolves(
    { git, root }: GitRepositoryInput,
    revision: string,
  ): Promise<boolean> {
    const ran = await this.executable.internal({
      git,
      args: ["rev-parse", "--verify", "--quiet", revision],
      cwd: root,
    });
    return succeeded(ran);
  }
}
