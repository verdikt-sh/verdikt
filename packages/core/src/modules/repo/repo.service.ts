import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import {
  type GitCommitFileInput,
  type GitFileCommit,
  type GitCommitsInput,
  type GitFilesRestoreInput,
  type GitFilePathsInput,
  type GitFilesChangedInput,
  GitService,
  type GitTreeBlob,
  type GitTreeFile,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import type { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import {
  BranchGoneException,
  RepoGoneException,
} from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import type {
  RepoView,
  RepoIdentity,
  RepoBase,
  RepoBranch,
  RepoStartInput,
  StartRefAsk,
  RepoBaseFilesInput,
  RepoFileChangeInput,
  RepoForkInput,
  RepoWorktreeInput,
  RepoFork,
} from "@repo/core/modules/repo/domain/repo/repo.types";
import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";
import { RepoBaseService } from "@repo/core/modules/repo/services/repo-base/repo-base.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type {
  RepoView,
  RepoIdentity,
  RepoBase,
  RepoBranch,
  RepoStartInput,
  StartRefAsk,
  RepoBaseFilesInput,
  RepoForkInput,
  RepoWorktreeInput,
  RepoFork,
} from "@repo/core/modules/repo/domain/repo/repo.types";

export type RepoBaseFile = GitTreeFile;

export type RepoCommitFile = GitTreeBlob;

const ORIGIN_BRANCHES = "refs/remotes/origin/";

const UNREAD: GitTreeBlob = { mode: "unread", bytes: null };

function viewOf({ id, root, name, startRef }: RepoAggregate): RepoView {
  return { id, root, name, startRef };
}

@Injectable()
export class RepoService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly git: GitService,
    private readonly remotes: RepoRemoteDomainService,
    private readonly worktrees: WorktreeService,
    private readonly bases: RepoBaseService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "repo" });
  }

  public base(repo: Pick<RepoView, "root">): Promise<RepoBase | null> {
    return this.bases.read(repo);
  }

  public async isBaseMissing({
    root,
  }: Pick<RepoView, "root">): Promise<boolean> {
    const missing = await this.unlessGitFails(
      "whether a repo has a base ref could not be told",
      async () =>
        (await this.git.baseRef(root)) === null &&
        (await this.git.branchRefs(root)).some(({ ref }) =>
          ref.startsWith(ORIGIN_BRANCHES),
        ),
    );
    return missing ?? false;
  }

  public async startAt({
    root,
    ref,
  }: RepoStartInput): Promise<RepoBase | null> {
    if (ref === null) {
      return this.base({ root });
    }
    const found = await this.git.refAt(root, ref);
    if (found === null) {
      throw new BranchGoneException("the branch to start from is gone", {
        metadata: { ref },
      });
    }
    return { ref: found.name, commit: found.commit, refFile: found.refFile };
  }

  public async startNameOf({
    root,
    ref,
  }: RepoStartInput): Promise<string | null> {
    const chosen =
      ref === null
        ? null
        : await this.unlessGitFails(
            "the branch to start from could not be read",
            () => this.git.refAt(root, ref),
          );
    return (
      chosen?.name ??
      (await this.base({ root }))?.ref ??
      this.currentBranch({ root })
    );
  }

  public async startRefOf(
    { root }: Pick<RepoView, "root">,
    { startRef, taskId }: StartRefAsk,
  ): Promise<string | null> {
    if (taskId === null) {
      return startRef;
    }
    const { startRef: started } = await this.worktrees.startOf(taskId);
    const found = started === null ? null : await this.git.refAt(root, started);
    return found === null ? null : started;
  }

  public async isUncommittedOffered({
    root,
    ref,
  }: RepoStartInput): Promise<boolean> {
    if (ref === null) {
      return true;
    }
    const [base, current] = await Promise.all([
      this.base({ root }),
      this.currentBranch({ root }),
    ]);
    return (
      ref === `refs/remotes/${base?.ref ?? ""}` ||
      ref === `refs/heads/${current ?? ""}`
    );
  }

  public async branches({
    root,
  }: Pick<RepoView, "root">): Promise<RepoBranch[]> {
    const [listed, base, current] = await Promise.all([
      this.git.branchRefs(root),
      this.git.baseRef(root),
      this.git.currentBranch(root),
    ]);
    const branches = listed.map((branch): RepoBranch => {
      const checkedOut = branch.place === "local" && branch.name === current;
      return {
        ...branch,
        checkedOut,
        isDefault:
          base === null
            ? checkedOut
            : branch.place === "remote" && branch.name === base.name,
      };
    });
    return branches.toSorted(
      (left, right) =>
        Number(left.place === "local") - Number(right.place === "local") ||
        Number(right.isDefault) - Number(left.isDefault),
    );
  }

  public async forkOf({ root, base }: RepoForkInput): Promise<RepoFork> {
    const head = await this.headOf(root);
    return {
      head,
      fork:
        head === null
          ? null
          : await this.mergeBase({ root, from: head, to: base.commit }),
    };
  }

  public async startOf({
    root,
    worktree,
    startRef,
  }: RepoWorktreeInput): Promise<string | null> {
    const [from, to] = await Promise.all([
      this.headOf(worktree),
      this.startAt({ root, ref: startRef }).then(
        (start) => start?.commit ?? this.headOf(root),
      ),
    ]);
    return from === null || to === null
      ? null
      : this.mergeBase({ root, from, to });
  }

  public async isBehind({ root, from, to }: GitCommitsInput): Promise<boolean> {
    return from !== to && (await this.mergeBase({ root, from, to })) === from;
  }

  public headOf(root: string): Promise<string | null> {
    return this.unlessGitFails(
      "the commit a checkout is on could not be read",
      () => this.git.head(root),
    );
  }

  public async remoteRefsFolder({
    root,
  }: Pick<RepoView, "root">): Promise<string | null> {
    return this.unlessGitFails(
      "the folder of a repo's remote refs could not be found",
      () => this.git.remoteRefsFolder(root),
    );
  }

  public baseFiles(input: RepoBaseFilesInput): Promise<RepoBaseFile[] | null> {
    return this.unlessGitFails(
      "the files of a repo's base ref could not be read",
      () => this.git.treeFiles(input),
    );
  }

  public async committedFiles({
    root,
    folder,
  }: Pick<
    RepoBaseFilesInput,
    "root" | "folder"
  >): Promise<ReadonlySet<string> | null> {
    const files = await this.baseFiles({
      root,
      folder,
      commit: "HEAD",
      keep: () => true,
      maxBytes: 0,
    });
    if (files !== null) {
      return new Set(files.map(({ path }) => path));
    }
    return (await this.hasNoCommit(root)) ? new Set() : null;
  }

  public ignoredPaths(input: GitFilePathsInput): Promise<Set<string> | null> {
    return this.unlessGitFails(
      "the files git ignores in a repo could not be told",
      () => this.git.ignoredPaths(input),
    );
  }

  public setAsideFiles(input: GitFilePathsInput): Promise<Set<string> | null> {
    return this.unlessGitFails(
      "the files git leaves alone in a repo could not be told",
      () => this.git.setAsideFiles(input),
    );
  }

  public recasedFiles(
    input: GitFilesChangedInput,
  ): Promise<Set<string> | null> {
    return this.unlessGitFails(
      "the files a repo's base ref names in another case could not be told",
      () => this.git.recasedFiles(input),
    );
  }

  public heldFiles(input: GitFilePathsInput): Promise<Set<string> | null> {
    return this.unlessGitFails(
      "the files git holds in a repo could not be told",
      () => this.git.heldFiles(input),
    );
  }

  public changedFiles(
    input: GitFilesChangedInput,
  ): Promise<Set<string> | null> {
    return this.unlessGitFails(
      "the files that differ from a repo's base ref could not be told",
      () => this.git.changedFiles(input),
    );
  }

  public async lastChangeOf({
    commit,
    ...file
  }: RepoFileChangeInput): Promise<GitFileCommit | null> {
    const { root, path } = file;
    const [changed, last] = await Promise.all([
      commit === null
        ? this.changedFiles({ root, commit: "HEAD", paths: [path] })
        : new Set<string>(),
      this.unlessGitFails(
        "who changed a file of a repo could not be told",
        () => this.git.lastCommitOf({ ...file, commit: commit ?? "HEAD" }),
      ),
    ]);
    return changed?.has(path) === false ? last : null;
  }

  public async baseFile(
    input: GitCommitFileInput,
  ): Promise<RepoCommitFile | null> {
    const read = await this.unlessGitFails(
      "a file of a repo's base ref could not be read",
      async () => ({ blob: await this.git.treeFile(input) }),
    );
    return read === null ? UNREAD : read.blob;
  }

  public currentBranch({
    root,
  }: Pick<RepoView, "root">): Promise<string | null> {
    return this.unlessGitFails(
      "the branch a repo's checkout is on could not be read",
      () => this.git.currentBranch(root),
    );
  }

  public async restoreFiles(input: GitFilesRestoreInput): Promise<boolean> {
    return (
      (await this.unlessGitFails(
        "files of a repo could not be restored from its base ref",
        () => this.git.restoreFiles(input),
      )) ?? false
    );
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      for (const repo of await this.connected()) {
        this.fetchBase(repo);
      }
    } catch (error) {
      this.logger.error("the repos to fetch at start could not be read", {
        err: error,
      });
    }
  }

  public fetchBase(repo: RepoView): void {
    this.bases.fetch(repo);
  }

  public fetchAhead(repo: RepoView, startRef: string | null): void {
    this.bases.fetchAhead(repo, startRef);
  }

  public freshStart(repo: RepoView, startRef: string | null): Promise<void> {
    return this.bases.freshStart(repo, startRef);
  }

  public async remoteOf({
    root,
  }: Pick<RepoView, "root">): Promise<string | null> {
    const url = await this.git.originUrl(root);
    return url === null ? null : this.remotes.of(url);
  }

  public async remotesOf({ root }: Pick<RepoView, "root">): Promise<string[]> {
    const urls = await this.git.remoteUrls(root);
    return urls.map((url) => this.remotes.of(url) ?? url);
  }

  private originsOf(repos: readonly RepoView[]): Promise<(string | null)[]> {
    return Promise.all(
      repos.map((repo) => this.remoteOf(repo).catch(() => null)),
    );
  }

  public async idsByRemote(): Promise<Map<string, string>> {
    const repos = await this.connected();
    const remotes = await this.originsOf(repos);
    const ids = new Map<string, string>();
    for (const [index, { id }] of repos.entries()) {
      const remote = remotes[index] ?? null;
      if (remote !== null && !ids.has(remote)) {
        ids.set(remote, id);
      }
    }
    return ids;
  }

  public async get(id: string): Promise<RepoView> {
    const repo = await this.repos.getById(id);
    if (repo === null) {
      throw new RepoGoneException("no repo has this id", {
        metadata: { id },
      });
    }
    return viewOf(repo);
  }

  public async matching(identity: RepoIdentity): Promise<RepoView | null> {
    return (await this.allMatching(identity))[0] ?? null;
  }

  public async onlyMatching(identity: RepoIdentity): Promise<RepoView | null> {
    const [repo, ...others] = await this.allMatching(identity);
    return repo === undefined || others.length > 0 ? null : repo;
  }

  private async allMatching({
    remote,
    name,
  }: RepoIdentity): Promise<RepoView[]> {
    const repos = await this.connected();
    if (remote !== null) {
      const remotes = await this.originsOf(repos);
      const byRemote = repos.filter(
        (_repo, index) => remotes[index] === remote,
      );
      if (byRemote.length > 0) {
        return byRemote;
      }
    }
    return repos.filter((repo) => repo.name === name);
  }

  public async connected(): Promise<RepoView[]> {
    const repos = await this.repos.findAll();
    return repos.filter((repo) => repo.isConnected()).map(viewOf);
  }

  public async known(): Promise<RepoView[]> {
    return (await this.repos.findAll()).map(viewOf);
  }

  public async atRoot(root: string): Promise<RepoView | null> {
    const repo = await this.repos.findByRoot(root);
    return repo === null ? null : viewOf(repo);
  }

  private async hasNoCommit(root: string): Promise<boolean> {
    const [head, branch] = await Promise.all([
      this.unlessGitFails("the commit of a repo could not be read", () =>
        this.git.head(root),
      ),
      this.currentBranch({ root }),
    ]);
    return head === null && branch !== null;
  }

  private mergeBase(input: GitCommitsInput): Promise<string | null> {
    return this.unlessGitFails(
      "the commit two branches left each other at could not be read",
      () => this.git.mergeBase(input),
    );
  }

  private async unlessGitFails<T>(
    message: string,
    read: () => Promise<T | null>,
  ): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof GitMissingException)) {
        this.logger.warn(message, { err: error });
      }
      return null;
    }
  }
}
