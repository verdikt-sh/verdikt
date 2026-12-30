import { isThere } from "@repo/core/libs/fs/is-there";
import { GitIgnoreClient } from "@repo/core/modules/git/adapters/git-switch/git-ignore.client";
import { GitLockClient } from "@repo/core/modules/git/adapters/git-switch/git-lock.client";
import {
  entryAt,
  GitObstacleClient,
} from "@repo/core/modules/git/adapters/git-switch/git-obstacle.client";
import { GitRunningClient } from "@repo/core/modules/git/adapters/git-switch/git-running.client";
import type {
  GitCheckoutInput,
  GitCheckpoint,
  GitCheckpointInput,
  GitIgnoredInput,
  GitListedRef,
  GitLocksInput,
  GitNewBranchInput,
  GitObstacle,
  GitOperation,
  GitPathsSnapshotInput,
  GitSwitchPort,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import type { CliGitAdapterOptions } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { GitBaseClient } from "@repo/core/modules/git/adapters/git/git-base.client";
import {
  GitCommitClient,
  type WriteCall,
} from "@repo/core/modules/git/adapters/git/git-commit.client";
import { GitExecutableClient } from "@repo/core/modules/git/adapters/git/git-executable.client";
import {
  GitIndexClient,
  nulList,
} from "@repo/core/modules/git/adapters/git/git-index.client";
import {
  LIST_MAX_BYTES,
  WRITE_TIMEOUT_MS,
} from "@repo/core/modules/git/adapters/git/git-nested.client";
import {
  lines,
  succeeded,
  text,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import { GitTreeClient } from "@repo/core/modules/git/adapters/git/git-tree.client";
import type {
  GitBetweenInput,
  GitRefPrefixInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const MARKS = [
  ["rebase-merge", "rebase"],
  ["rebase-apply", "rebase"],
  ["MERGE_HEAD", "merge"],
  ["CHERRY_PICK_HEAD", "cherry-pick"],
  ["REVERT_HEAD", "revert"],
  ["BISECT_LOG", "bisect"],
] as const satisfies readonly (readonly [string, GitOperation])[];

const LOCK_PASSES_MS = 1000;
const LOCK_ENDS_MS = 2000;

const REASON = "verdikt: the worktree goes to another run";

export class CliGitSwitchAdapter implements GitSwitchPort {
  private readonly executable: GitExecutableClient;
  private readonly commits: GitCommitClient;
  private readonly bases: GitBaseClient;
  private readonly obstacles: GitObstacleClient;
  private readonly indexes = new GitIndexClient((repo, call) =>
    this.write(repo, Array.isArray(call) ? { args: call } : call),
  );
  private readonly running = new GitRunningClient({
    tool: (command, args) => this.executable.tool(command, args),
  });
  private readonly ignores = new GitIgnoreClient({
    indexes: this.indexes,
    write: (repo, call) => this.write(repo, call),
  });

  public constructor(options: CliGitAdapterOptions) {
    this.executable = new GitExecutableClient(options);
    const runs = {
      run: (...call: Parameters<GitExecutableClient["internal"]>) =>
        this.executable.internal(...call),
      filters: (...call: Parameters<GitExecutableClient["filterOverrides"]>) =>
        this.executable.filterOverrides(...call),
      isDone: (
        ...call: Parameters<GitExecutableClient["isSnapshotStepDone"]>
      ) => this.executable.isSnapshotStepDone(...call),
    };
    this.commits = new GitCommitClient(runs);
    this.bases = new GitBaseClient({ read: runs.run });
    const trees = new GitTreeClient({
      read: (invocation, read) =>
        runs.run(invocation, { ...read, maxBytes: LIST_MAX_BYTES }),
    });
    this.obstacles = new GitObstacleClient({
      runs,
      write: (repo, call) => this.write(repo, call),
      changesBetween: (input) => this.commits.changesBetween(input),
      setAside: (input) => trees.setAside(input),
    });
  }

  public async operation(
    repo: GitRepositoryInput,
  ): Promise<GitOperation | null> {
    const [marks, unmerged] = await Promise.all([
      this.gitPaths(
        repo,
        MARKS.map(([mark]) => mark),
      ),
      this.write(repo, { args: ["ls-files", "--unmerged", "-z"] }),
    ]);
    if (!succeeded(unmerged)) {
      throw unreadError("git could not tell what is under way", unmerged);
    }
    const there = await Promise.all(marks.map(isThere));
    const found = MARKS[there.indexOf(true)] ?? null;
    if (found !== null) {
      return found[1];
    }
    if (unmerged.output.length > 0) {
      return "conflict";
    }
    return (await this.locksOf(repo).isHeld(LOCK_PASSES_MS)) ? "locked" : null;
  }

  public async checkpoint({
    folders,
    message,
    ...repo
  }: GitCheckpointInput): Promise<GitCheckpoint | null> {
    const [head, branch] = await Promise.all([
      this.bases.head(repo),
      this.bases.currentBranch(repo),
    ]);
    if (head === null) {
      return null;
    }
    const taken = await this.commits.snapshotWithTree({
      ...repo,
      parent: head,
      message,
      folders,
      fromIndex: true,
      staged: true,
    });
    return taken === null ? null : { ...taken, head, branch };
  }

  public ignoredIn(input: GitIgnoredInput): Promise<string[]> {
    return this.ignores.ignoredIn(input);
  }

  public clearLocks({ since, ...repo }: GitLocksInput): Promise<boolean> {
    return this.locksOf(repo).clear(since, LOCK_ENDS_MS);
  }

  public async snapshotPaths({
    base,
    paths,
    message,
    ...repo
  }: GitPathsSnapshotInput): Promise<string | null> {
    const there: string[] = [];
    const gone: string[] = [];
    for (const path of paths) {
      const found = (await entryAt(repo.root, path)) === "file" ? there : gone;
      found.push(path);
    }
    const tree = await this.indexes.apart(async (index) => {
      const env = { GIT_INDEX_FILE: index };
      const update = (flags: string[], listed: string[]): WriteCall => ({
        args: ["update-index", ...flags, "-z", "--stdin"],
        input: nulList(listed),
        env,
      });
      const done =
        succeeded(await this.write(repo, { args: ["read-tree", base], env })) &&
        succeeded(await this.write(repo, update(["--force-remove"], gone))) &&
        (await this.filtered(repo, update(["--add", "--replace"], there)));
      const ran = done
        ? await this.write(repo, { args: ["write-tree"], env })
        : null;
      return ran !== null && succeeded(ran) ? text(ran.output) : null;
    });
    return tree === null
      ? null
      : this.commits.commitTree({ ...repo, tree, parent: base, message });
  }

  public obstacle(input: GitBetweenInput): Promise<GitObstacle | null> {
    return this.obstacles.find(input);
  }

  public async createBranch({
    branch,
    commit,
    ...repo
  }: GitNewBranchInput): Promise<boolean> {
    const none = "0".repeat(commit.length);
    const args = ["update-ref", "-m", REASON, `refs/heads/${branch}`];
    return succeeded(await this.write(repo, { args: [...args, commit, none] }));
  }

  public async dropBranch({
    branch,
    commit,
    ...repo
  }: GitNewBranchInput): Promise<boolean> {
    const args = ["update-ref", "-d", `refs/heads/${branch}`, commit];
    return succeeded(await this.write(repo, { args }));
  }

  public async checkOut({
    branch,
    commit,
    index,
    ...repo
  }: GitCheckoutInput): Promise<boolean> {
    const moved = await this.write(repo, {
      args:
        branch === null
          ? ["update-ref", "--no-deref", "-m", REASON, "HEAD", commit]
          : ["symbolic-ref", "-m", REASON, "HEAD", `refs/heads/${branch}`],
    });
    if (
      !succeeded(moved) ||
      !succeeded(
        await this.write(repo, { args: ["read-tree", "--reset", index] }),
      )
    ) {
      return false;
    }
    await this.filtered(repo, {
      args: ["update-index", "-q", "--refresh"],
    });
    return true;
  }

  public async refsUnder({
    prefix,
    ...repo
  }: GitRefPrefixInput): Promise<GitListedRef[]> {
    const ran = await this.write(repo, {
      args: [
        "for-each-ref",
        "--format=%(refname) %(objectname) %(creatordate:iso-strict) %(parent)",
        prefix,
      ],
    });
    if (!succeeded(ran)) {
      throw unreadError("git could not list the refs", ran);
    }
    return lines(ran).flatMap((line) => {
      const [ref = "", commit = "", at = "", parent = ""] = line.split(" ");
      return ref === ""
        ? []
        : [
            {
              ref,
              commit,
              parent: parent === "" ? null : parent,
              at: new Date(at),
            },
          ];
    });
  }

  private locksOf(repo: GitRepositoryInput): GitLockClient {
    return new GitLockClient({
      pathsOf: (names) => this.gitPaths(repo, names),
      isGitAtWork: () => this.running.isAtWork(repo.root),
    });
  }

  private async gitPaths(
    repo: GitRepositoryInput,
    names: readonly string[],
  ): Promise<string[]> {
    const placed = await this.write(repo, {
      args: [
        "rev-parse",
        "--path-format=absolute",
        ...names.flatMap((name) => ["--git-path", name]),
      ],
    });
    if (!succeeded(placed)) {
      throw unreadError("git could not tell where it keeps its state", placed);
    }
    return lines(placed);
  }

  private write(
    { git, root }: GitRepositoryInput,
    { args, ...options }: WriteCall,
  ): Promise<RunOutput> {
    return this.executable.internal(
      { git, args, cwd: root },
      {
        timeoutMs: WRITE_TIMEOUT_MS,
        maxBytes: LIST_MAX_BYTES,
        ...options,
      },
    );
  }

  private async filtered(
    { git, root }: GitRepositoryInput,
    { args, ...options }: WriteCall,
  ): Promise<boolean> {
    const invocation = { git, args, cwd: root };
    return succeeded(
      await this.executable.internal(invocation, {
        timeoutMs: WRITE_TIMEOUT_MS,
        ...options,
        overrides: await this.executable.filterOverrides(invocation),
      }),
    );
  }
}
